import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { DashboardSkeleton, FolderCardSkeleton, PaperRowSkeleton } from '../components/Skeleton';
import { Paper } from '../types';
import { supabase } from '../lib/supabase';
import { fetchPapers, uploadPaper, updatePaper, deletePaper, restorePaper, PaperRecord, fetchProjects, createProject, updateProject, deleteProject, Project, fetchNotifications, markNotificationRead, markAllNotificationsRead, Notification, fetchProfile, updateProfile, uploadAvatar, UserProfileData } from '../lib/api';
import { cachedFetch, invalidateCache } from '../lib/cache';

// Color Palette Definition
const COLOR_OPTIONS = [
    // Red
    { hex: '#782F2F', name: 'Vintage Wine', gradientTo: '#5a2323', border: '#4a1d1d' },
    { hex: '#A65D48', name: 'Terracotta', gradientTo: '#8a4d3b', border: '#6e3d2f' },
    // Blue
    { hex: '#2F3E46', name: 'Midnight Ink', gradientTo: '#1f2a30', border: '#161e22' },
    { hex: '#5B7C8C', name: 'Slate Stone', gradientTo: '#4a6572', border: '#394e58' },
    // Green
    { hex: '#354F42', name: 'Library Green', gradientTo: '#2a3f35', border: '#1f2f27' },
    { hex: '#606C38', name: 'Dried Moss', gradientTo: '#4d562d', border: '#3a4122' },
    // Yellow/Earth
    { hex: '#C69C6D', name: 'Raw Leather', gradientTo: '#a6835b', border: '#866949' },
    { hex: '#BF9B30', name: 'Antique Gold', gradientTo: '#997c26', border: '#735d1d' },
    // Neutral
    { hex: '#4A403A', name: 'Coffee Bean', gradientTo: '#362f2a', border: '#2b2521' },
    { hex: '#5C5552', name: 'Warm Stone', gradientTo: '#45403d', border: '#363230' },
];

interface UserProfile {
    name: string;
    email: string;
    avatar: string;
}

const DEFAULT_PROFILE: UserProfile = {
    name: 'Researcher',
    email: '',
    avatar: ''
};

// Extended Paper type for deleted items
type ArchivePaper = Paper & { progress: number, themeId?: string, folderId?: string | undefined };
type DeletedPaper = ArchivePaper & { deletedAt: string };

const Dashboard: React.FC = () => {
    const navigate = useNavigate();
    const searchInputRef = useRef<HTMLInputElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const searchContainerRef = useRef<HTMLDivElement>(null);

    // --- 用户认证 State ---
    const [currentUserId, setCurrentUserId] = useState<string | null>(null);
    const [isLoadingPapers, setIsLoadingPapers] = useState(true);
    const [uploadProgress, setUploadProgress] = useState<string | null>(null);

    // --- Global State ---
    const [activeFolderId, setActiveFolderId] = useState<string | null>(null);

    // --- User Profile State (Persisted) ---
    const [userProfile, setUserProfile] = useState<UserProfile>(DEFAULT_PROFILE);
    // Temporary state for editing in modal
    const [tempProfile, setTempProfile] = useState<UserProfile>(DEFAULT_PROFILE);
    // 头像上传中状态
    const [isAvatarUploading, setIsAvatarUploading] = useState(false);

    // --- 通知 State ---
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [selectedNotification, setSelectedNotification] = useState<Notification | null>(null);

    // 加载用户认证信息和个人资料
    useEffect(() => {
        // 获取当前登录用户 ID
        supabase.auth.getSession().then(({ data: { session } }) => {
            if (session?.user) {
                setCurrentUserId(session.user.id);
                // 从后端加载完整 profile
                loadUserProfile();
            }
        });
    }, []);

    // 从后端加载用户 Profile
    const loadUserProfile = useCallback(async () => {
        try {
            const { profile } = await fetchProfile();
            setUserProfile({
                name: profile.display_name || 'Researcher',
                email: profile.email || '',
                avatar: profile.avatar_url || '',
            });
        } catch (err) {
            console.error('加载用户资料失败:', err);
        }
    }, []);

    // 加载通知列表
    const loadNotifications = useCallback(async () => {
        try {
            const { notifications: data } = await fetchNotifications();
            setNotifications(data);
        } catch (err) {
            console.error('加载通知列表失败:', err);
        }
    }, []);

    // 当用户 ID 加载完成后加载通知
    useEffect(() => {
        if (currentUserId) {
            loadNotifications();
        }
    }, [currentUserId, loadNotifications]);

    // 从后端加载论文列表（带缓存）
    const loadPapers = useCallback(async () => {
        if (!currentUserId) return;
        setIsLoadingPapers(true);
        try {
            // 使用缓存 + stale-while-revalidate 策略
            const updatePapersUI = (activeRes: { papers: PaperRecord[] }, deletedRes: { papers: PaperRecord[] }) => {
                const mappedPapers: ArchivePaper[] = activeRes.papers.map(p => ({
                    id: p.id,
                    title: p.title || p.filename.replace('.pdf', ''),
                    authors: p.authors || '',
                    year: p.year || new Date().getFullYear(),
                    type: 'PDF',
                    coverStyle: 'standard' as const,
                    progress: p.progress || 0,
                    folderId: p.project_id || undefined,
                    themeId: 'default',
                    _status: p.status,
                    _fileUrl: p.file_url,
                }));
                setArchivePapers(mappedPapers);

                const deletedOnly = deletedRes.papers.filter(p => p.deleted_at);
                const mappedDeleted: DeletedPaper[] = deletedOnly.map(p => ({
                    id: p.id,
                    title: p.title || p.filename.replace('.pdf', ''),
                    authors: p.authors || '',
                    year: p.year || new Date().getFullYear(),
                    type: 'PDF',
                    coverStyle: 'standard' as const,
                    progress: p.progress || 0,
                    folderId: p.project_id || undefined,
                    themeId: 'default',
                    deletedAt: new Date(p.deleted_at!).toLocaleDateString(),
                }));
                setDeletedPapers(mappedDeleted);
            };

            const [activeRes, deletedRes] = await Promise.all([
                cachedFetch(
                    `papers_${currentUserId}`,
                    () => fetchPapers({ userId: currentUserId }),
                    5 * 60 * 1000,
                    (freshData) => {
                        // 后台刷新回调
                        cachedFetch(
                            `papers_deleted_${currentUserId}`,
                            () => fetchPapers({ userId: currentUserId, includeDeleted: true }),
                            5 * 60 * 1000,
                        ).then(deletedData => updatePapersUI(freshData, deletedData));
                    },
                ),
                cachedFetch(
                    `papers_deleted_${currentUserId}`,
                    () => fetchPapers({ userId: currentUserId, includeDeleted: true }),
                    5 * 60 * 1000,
                ),
            ]);

            updatePapersUI(activeRes, deletedRes);
        } catch (err) {
            console.error('加载论文列表失败:', err);
        } finally {
            setIsLoadingPapers(false);
        }
    }, [currentUserId]);

    useEffect(() => {
        loadPapers();
    }, [loadPapers]);



    // 处理 URL 参数（例如重置密码后跳转到账号与安全页面）
    const [searchParams] = useSearchParams();
    useEffect(() => {
        const tab = searchParams.get('tab');
        if (tab === 'account') {
            // 打开设置弹窗并切换到账号与安全标签
            setTempProfile({ ...userProfile });
            setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
            setPasswordError('');
            setPasswordSuccess('');
            setActiveSettingTab('account');
            setIsProfileOpen(true);
        }
    }, [searchParams]);

    // --- PROJECT (FOLDER) MODAL STATE ---
    const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
    const [projectModalMode, setProjectModalMode] = useState<'create' | 'edit'>('create');
    const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
    const [isProjectDeleteConfirming, setIsProjectDeleteConfirming] = useState(false);
    const [projectFormData, setProjectFormData] = useState({
        title: '',
        subtitle: '',
        color: COLOR_OPTIONS[6] // Default to Raw Leather
    });

    // --- CREATE NEW PAPER MODAL STATE ---
    const [isCreatePaperModalOpen, setIsCreatePaperModalOpen] = useState(false);
    // Updated to include folderId
    const [createPaperFormData, setCreatePaperFormData] = useState({
        title: '',
        subtitle: '',
        folderId: '' as string,
        file: null as File | null
    });
    const paperFileInputRef = useRef<HTMLInputElement>(null);

    // --- EDIT PAPER MODAL STATE ---
    const [isEditPaperModalOpen, setIsEditPaperModalOpen] = useState(false);
    // Updated to include folderId
    const [editPaperFormData, setEditPaperFormData] = useState({
        id: '',
        title: '',
        subtitle: '',
        folderId: '' as string
    });
    const [isPaperDeleteConfirming, setIsPaperDeleteConfirming] = useState(false); // For single paper deletion in edit modal

    // --- Other Modals State ---
    const [isNotificationOpen, setIsNotificationOpen] = useState(false);
    const [isProfileOpen, setIsProfileOpen] = useState(false);
    const [activeSettingTab, setActiveSettingTab] = useState('general');
    const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);
    const [isAddModalOpen, setIsAddModalOpen] = useState(false); // For adding existing papers to folder

    // --- Password State ---
    const [passwordForm, setPasswordForm] = useState({
        currentPassword: '',
        newPassword: '',
        confirmPassword: ''
    });
    const [showCurrentPassword, setShowCurrentPassword] = useState(false);
    const [showNewPassword, setShowNewPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [passwordError, setPasswordError] = useState('');
    const [passwordSuccess, setPasswordSuccess] = useState('');

    // --- Selection / Management State ---
    const [isSelectionMode, setIsSelectionMode] = useState(false);
    const [selectedPaperIds, setSelectedPaperIds] = useState<Set<string>>(new Set());
    const [papersToAddSelected, setPapersToAddSelected] = useState<Set<string>>(new Set());
    const [isBatchDeleteConfirming, setIsBatchDeleteConfirming] = useState(false);

    // New state for empty trash confirmation
    const [isEmptyTrashConfirming, setIsEmptyTrashConfirming] = useState(false);

    // --- Search State ---
    const [searchQuery, setSearchQuery] = useState('');
    const [isSearchFocused, setIsSearchFocused] = useState(false);

    // Folders State
    const [folders, setFolders] = useState<any[]>([]);

    // 论文列表（从后端加载）
    const [archivePapers, setArchivePapers] = useState<ArchivePaper[]>([]);

    // Deleted Papers State
    const [deletedPapers, setDeletedPapers] = useState<DeletedPaper[]>([]);

    // Load projects from backend（带缓存）
    const loadProjects = useCallback(async () => {
        if (!currentUserId) return;
        try {
            const result = await cachedFetch(
                `projects_${currentUserId}`,
                () => fetchProjects(currentUserId),
                5 * 60 * 1000,
                (freshData) => {
                    // 后台刷新回调：用最新数据更新 UI
                    const mappedFolders = freshData.projects.map(p => {
                        const colorOpt = COLOR_OPTIONS.find(c => c.hex === p.color) || COLOR_OPTIONS[6];
                        return {
                            id: p.id, title: p.title, subtitle: p.subtitle || '',
                            itemCount: 0, progress: 0,
                            gradientFrom: colorOpt.hex, gradientTo: colorOpt.gradientTo,
                            borderColor: colorOpt.border, textColor: '#171412', themeId: 'custom'
                        };
                    });
                    setFolders(mappedFolders);
                },
            );
            const projects = result.projects;
            // Map API projects to UI folders
            const mappedFolders = projects.map(p => {
                const colorOpt = COLOR_OPTIONS.find(c => c.hex === p.color) || COLOR_OPTIONS[6];
                return {
                    id: p.id,
                    title: p.title,
                    subtitle: p.subtitle || '',
                    itemCount: 0, // Will be updated by useEffect
                    progress: 0,
                    gradientFrom: colorOpt.hex,
                    gradientTo: colorOpt.gradientTo,
                    borderColor: colorOpt.border,
                    textColor: '#171412',
                    themeId: 'custom'
                };
            });
            setFolders(mappedFolders);
        } catch (err) {
            console.error('Failed to load projects', err);
        }
    }, [currentUserId]);

    useEffect(() => {
        loadProjects();
    }, [loadProjects]);

    // Update folder item counts when papers change
    useEffect(() => {
        setFolders(prev => prev.map(f => ({
            ...f,
            itemCount: archivePapers.filter(p => p.folderId === f.id).length
        })));
    }, [archivePapers]);

    const activeFolder = folders.find(f => f.id === activeFolderId);
    // Filter papers for the current view
    const currentPapers = activeFolderId
        ? archivePapers.filter(p => p.folderId === activeFolderId)
        : archivePapers; // Show all in main dashboard (or logic can be changed)

    // Papers available to add (only unassigned papers)
    // OPTIMIZATION: Only allow adding papers that are NOT in any folder yet.
    const availableToAddPapers = activeFolderId
        ? archivePapers.filter(p => !p.folderId)
        : [];

    // UNIFIED PAPER STYLE: Parchment (#fffff0) with Caramel (#a0522d) border
    const getPaperStyle = () => {
        return 'bg-[#fffff0] border-[#a0522d]';
    };

    const PaperCardSkeleton = ({ delay = 0 }: { delay?: number }) => (
        <div className="aspect-[3/4] rounded-r-lg rounded-l-[2px] overflow-hidden" style={{
            background: 'linear-gradient(145deg, #faf6f1, #f0eae3)',
            borderLeft: '6px solid rgba(160,82,45,0.15)',
            animation: 'skeleton-pulse 1.5s ease-in-out infinite',
            animationDelay: `${delay}s`,
        }}>
            <div className="p-5 h-full flex flex-col justify-between">
                <div>
                    <div style={{ width: '80%', height: 14, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.06)', marginBottom: 10 }} />
                    <div style={{ width: '55%', height: 10, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.04)', marginBottom: 6 }} />
                    <div style={{ width: '40%', height: 10, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.03)' }} />
                </div>
                <div style={{ width: '30%', height: 8, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.04)' }} />
            </div>
        </div>
    );

    // --- Search Logic ---
    const filteredSuggestions = searchQuery.trim() === ''
        ? []
        : archivePapers.filter(p =>
            p.title.toLowerCase().includes(searchQuery.toLowerCase())
        );

    const handleSearchSelect = (paperId: string) => {
        const paper = archivePapers.find(p => p.id === paperId);
        navigate(`/reader/${paperId}`, { state: { paperTitle: paper?.title } });
        setSearchQuery('');
        setIsSearchFocused(false);
    };

    // Improved: Click Outside Logic to handle focus
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
                setIsSearchFocused(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, []);

    // Improved: Button handler that doesn't steal focus
    const handleConsultClick = (e: React.MouseEvent) => {
        e.preventDefault(); // Prevent default form submission if any
        setIsSearchFocused(true); // Ensure search is active
        if (searchInputRef.current) {
            searchInputRef.current.focus();
        }
    };

    // --- Handlers ---

    const handleOpenProfile = () => {
        setTempProfile({ ...userProfile });
        // 每次打开设置弹窗时清空密码表单
        setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
        setPasswordError('');
        setPasswordSuccess('');
        setIsProfileOpen(true);
    };

    const handleSaveProfile = async () => {
        // 如果在账号与安全页面且密码表单有内容，处理密码更改
        if (activeSettingTab === 'account' && passwordForm.newPassword) {
            setPasswordError('');
            setPasswordSuccess('');

            // 验证密码长度
            if (passwordForm.newPassword.length < 6) {
                setPasswordError('密码长度至少6位');
                return;
            }

            // 验证两次密码一致
            if (passwordForm.newPassword !== passwordForm.confirmPassword) {
                setPasswordError('两次输入的密码不一致');
                return;
            }

            try {
                // 调用 Supabase 更新密码
                const { error } = await supabase.auth.updateUser({
                    password: passwordForm.newPassword
                });

                if (error) {
                    setPasswordError(error.message);
                    return;
                }

                // 密码更改成功，清空表单
                setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
                setPasswordSuccess('密码修改成功，请重新登录');

                // 登出当前会话
                await supabase.auth.signOut();

                setIsProfileOpen(false);

                // 延迟跳转到登录页
                setTimeout(() => {
                    navigate('/login');
                }, 1500);
            } catch (err: any) {
                setPasswordError(err.message || '密码修改失败，请重试');
            }
            return;
        }

        // 正常保存配置（调用后端 API 持久化到数据库）
        try {
            await updateProfile({ display_name: tempProfile.name });
            setUserProfile(tempProfile);
            setIsProfileOpen(false);
        } catch (err: any) {
            console.error('保存个人资料失败:', err);
            alert(`保存失败: ${err.message || '请稍后重试'}`);
        }
    };

    const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            const file = e.target.files[0];
            // 先本地预览
            const reader = new FileReader();
            reader.onload = (event) => {
                if (event.target?.result) {
                    setTempProfile(prev => ({ ...prev, avatar: event.target!.result as string }));
                }
            };
            reader.readAsDataURL(file);

            // 同时上传到 R2
            setIsAvatarUploading(true);
            try {
                const { avatar_url } = await uploadAvatar(file);
                // 上传成功后用真实 URL 替换预览 Base64
                setTempProfile(prev => ({ ...prev, avatar: avatar_url }));
                setUserProfile(prev => ({ ...prev, avatar: avatar_url }));
            } catch (err: any) {
                console.error('头像上传失败:', err);
                alert(`头像上传失败: ${err.message || '请稍后重试'}`);
                // 回退到原头像
                setTempProfile(prev => ({ ...prev, avatar: userProfile.avatar }));
            } finally {
                setIsAvatarUploading(false);
            }
        }
    };

    // --- PROJECT Handlers ---

    const handleOpenCreateProjectModal = () => {
        setProjectModalMode('create');
        setEditingProjectId(null);
        setProjectFormData({ title: '', subtitle: '', color: COLOR_OPTIONS[6] });
        setIsProjectModalOpen(true);
        setIsProjectDeleteConfirming(false);
    };

    const handleOpenEditProjectModal = (e: React.MouseEvent, folder: any) => {
        e.stopPropagation();
        setProjectModalMode('edit');
        setEditingProjectId(folder.id);
        setIsProjectDeleteConfirming(false);

        const matchingColor = COLOR_OPTIONS.find(c => c.hex === folder.gradientFrom) || COLOR_OPTIONS[6];

        setProjectFormData({
            title: folder.title,
            subtitle: folder.subtitle || '',
            color: matchingColor
        });
        setIsProjectModalOpen(true);
    };

    const handleSaveProject = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!currentUserId) return;

        try {
            if (projectModalMode === 'create') {
                const { project } = await createProject({
                    userId: currentUserId,
                    title: projectFormData.title || '未命名项目',
                    subtitle: projectFormData.subtitle,
                    color: projectFormData.color.hex
                });

                // Add to local state
                const colorOpt = COLOR_OPTIONS.find(c => c.hex === project.color) || COLOR_OPTIONS[6];
                const newFolderItem = {
                    id: project.id,
                    title: project.title,
                    subtitle: project.subtitle || '',
                    itemCount: 0,
                    progress: 0,
                    gradientFrom: colorOpt.hex,
                    gradientTo: colorOpt.gradientTo,
                    borderColor: colorOpt.border,
                    textColor: '#171412',
                    themeId: 'custom'
                };
                setFolders(prev => [newFolderItem, ...prev]);

            } else if (projectModalMode === 'edit' && editingProjectId) {
                const { project } = await updateProject(editingProjectId, {
                    title: projectFormData.title,
                    subtitle: projectFormData.subtitle,
                    color: projectFormData.color.hex
                });

                // Update local state
                setFolders(prev => prev.map(folder => {
                    if (folder.id === editingProjectId) {
                        const colorOpt = COLOR_OPTIONS.find(c => c.hex === project.color) || COLOR_OPTIONS[6];
                        return {
                            ...folder,
                            title: project.title,
                            subtitle: project.subtitle || '',
                            gradientFrom: colorOpt.hex,
                            gradientTo: colorOpt.gradientTo,
                            borderColor: colorOpt.border,
                        };
                    }
                    return folder;
                }));
            }

            setIsProjectModalOpen(false);
            setProjectFormData({ title: '', subtitle: '', color: COLOR_OPTIONS[6] });
            invalidateCache('projects_');

        } catch (err: any) {
            console.error('Failed to save project', err);
            alert(`保存项目失败: ${err.message || 'Unknown error'}`);
        }
    };

    const handleDeleteProject = async () => {
        if (!isProjectDeleteConfirming) {
            setIsProjectDeleteConfirming(true);
            return;
        }

        if (editingProjectId) {
            try {
                await deleteProject(editingProjectId);
                invalidateCache('projects_');
                invalidateCache('papers_');

                // Remove folder locally
                setFolders(prev => prev.filter(f => f.id !== editingProjectId));

                // Update papers locally (unassign folder)
                setArchivePapers(prev => prev.map(p => {
                    if (p.folderId === editingProjectId) {
                        return { ...p, folderId: undefined };
                    }
                    return p;
                }));

                setIsProjectModalOpen(false);
                setEditingProjectId(null);
                setIsProjectDeleteConfirming(false);
            } catch (err: any) {
                console.error('Failed to delete project', err);
                alert(`删除项目失败: ${err.message || 'Unknown error'}`);
            }
        }
    };

    // --- PAPER Handlers ---

    const handleOpenCreatePaperModal = () => {
        setCreatePaperFormData({
            title: '',
            subtitle: '',
            folderId: activeFolderId || '', // Default to current folder if present
            file: null
        });
        setIsCreatePaperModalOpen(true);
    };

    const handlePaperFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            const file = e.target.files[0];
            setCreatePaperFormData(prev => ({
                ...prev,
                file: file,
                title: prev.title || file.name.replace('.pdf', '')
            }));
        }
    };

    const handleSaveNewPaper = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!currentUserId) {
            alert('请先登录');
            return;
        }

        // 如果有文件，走完整上传流程
        if (createPaperFormData.file) {
            try {
                setUploadProgress('正在准备上传...');
                await uploadPaper({
                    file: createPaperFormData.file,
                    userId: currentUserId,
                    title: createPaperFormData.title || undefined,
                    authors: createPaperFormData.subtitle || undefined,
                    projectId: createPaperFormData.folderId || undefined,
                    onProgress: (stage) => setUploadProgress(stage),
                });
                setUploadProgress(null);
                setIsCreatePaperModalOpen(false);
                // 清除缓存并重新加载论文列表
                invalidateCache('papers_');
                await loadPapers();
            } catch (err: any) {
                console.error('上传论文失败:', err);
                setUploadProgress(null);
                alert(`上传失败: ${err.message}`);
            }
        } else {
            // 无文件时仅创建本地占位（兼容旧逻辑）
            const newPaper: ArchivePaper = {
                id: `paper-${Date.now()}`,
                title: createPaperFormData.title,
                authors: createPaperFormData.subtitle || '',
                year: new Date().getFullYear(),
                type: 'PDF',
                coverStyle: 'standard',
                progress: 0,
                folderId: createPaperFormData.folderId || undefined,
                themeId: 'default'
            };
            setArchivePapers([newPaper, ...archivePapers]);
            setIsCreatePaperModalOpen(false);
        }
    };

    const handleOpenEditPaperModal = (e: React.MouseEvent, paper: ArchivePaper) => {
        e.stopPropagation();
        setIsPaperDeleteConfirming(false);
        setEditPaperFormData({
            id: paper.id,
            title: paper.title,
            subtitle: paper.authors,
            folderId: paper.folderId || '' // Pre-fill with existing folder
        });
        setIsEditPaperModalOpen(true);
    };

    const handleSaveEditPaper = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            const folderId = editPaperFormData.folderId;
            const isUUID = folderId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(folderId);
            await updatePaper(editPaperFormData.id, {
                title: editPaperFormData.title,
                authors: editPaperFormData.subtitle,
                project_id: isUUID ? folderId : null,
            });
            // 本地同步更新
            setArchivePapers(prev => prev.map(p => {
                if (p.id === editPaperFormData.id) {
                    return {
                        ...p,
                        title: editPaperFormData.title,
                        authors: editPaperFormData.subtitle,
                        folderId: editPaperFormData.folderId || undefined
                    };
                }
                return p;
            }));
        } catch (err) {
            console.error('更新论文失败:', err);
        }
        setIsEditPaperModalOpen(false);
    };

    const handleDeletePaperFromModal = async () => {
        if (!isPaperDeleteConfirming) {
            setIsPaperDeleteConfirming(true);
            return;
        }

        try {
            // 调用后端软删除 API
            await deletePaper(editPaperFormData.id);
            invalidateCache('papers_');

            // 本地同步更新
            const paperToDelete = archivePapers.find(p => p.id === editPaperFormData.id);
            if (paperToDelete) {
                const paperWithTimestamp = {
                    ...paperToDelete,
                    deletedAt: new Date().toLocaleDateString()
                };
                setDeletedPapers(prev => [...prev, paperWithTimestamp]);
                setArchivePapers(prev => prev.filter(p => p.id !== editPaperFormData.id));
            }
        } catch (err) {
            console.error('删除论文失败:', err);
        }

        setIsEditPaperModalOpen(false);
        setIsPaperDeleteConfirming(false);
    };

    // --- OTHER Handlers ---

    const handleBatchDelete = () => {
        if (!isBatchDeleteConfirming) {
            setIsBatchDeleteConfirming(true);
            return;
        }

        // Identify papers to delete
        const papersToDelete = archivePapers.filter(p => selectedPaperIds.has(p.id));

        // Create deleted paper entries
        const papersWithTimestamp = papersToDelete.map(p => ({
            ...p,
            deletedAt: new Date().toLocaleDateString() // Simple date for display
        }));

        // Add to deleted state
        setDeletedPapers(prev => [...prev, ...papersWithTimestamp]);

        // Remove from active archive
        setArchivePapers(prev => prev.filter(p => !selectedPaperIds.has(p.id)));

        setSelectedPaperIds(new Set());
        setIsSelectionMode(false);
        setIsBatchDeleteConfirming(false);
    };

    const handleRestore = async (paper: DeletedPaper) => {
        try {
            await restorePaper(paper.id);
            invalidateCache('papers_');
            setDeletedPapers(prev => prev.filter(p => p.id !== paper.id));
            const folderExists = folders.some(f => f.id === paper.folderId);
            const restoredPaper: ArchivePaper = {
                ...paper,
                folderId: folderExists ? paper.folderId : undefined
            };
            setArchivePapers(prev => [...prev, restoredPaper]);
        } catch (err) {
            console.error('恢复论文失败:', err);
        }
    };

    const handlePermanentDelete = async (id: string) => {
        try {
            await deletePaper(id, true);
            invalidateCache('papers_');
            setDeletedPapers(prev => prev.filter(p => p.id !== id));
        } catch (err) {
            console.error('永久删除论文失败:', err);
        }
    };

    const handleEmptyTrash = async () => {
        if (isEmptyTrashConfirming) {
            // 批量永久删除所有回收站论文
            try {
                await Promise.all(
                    deletedPapers.map(paper => deletePaper(paper.id, true))
                );
                invalidateCache('papers_');
                setDeletedPapers([]);
            } catch (err) {
                console.error('清空回收站失败:', err);
                alert('清空回收站失败，请稍后重试');
            }
            setIsEmptyTrashConfirming(false);
        } else {
            setIsEmptyTrashConfirming(true);
            setTimeout(() => {
                setIsEmptyTrashConfirming(false);
            }, 4000);
        }
    };

    const handleMovePapers = async (targetFolderId: string) => {
        // 批量更新论文的 project_id
        try {
            await Promise.all(
                Array.from(selectedPaperIds).map(paperId =>
                    updatePaper(paperId, { project_id: targetFolderId })
                )
            );
            // 前端同步更新
            setArchivePapers(prev => prev.map(p => {
                if (selectedPaperIds.has(p.id)) {
                    return { ...p, folderId: targetFolderId };
                }
                return p;
            }));
        } catch (err) {
            console.error('移动论文失败:', err);
            alert('移动论文失败，请稍后重试');
        }
        setIsMoveModalOpen(false);
        setIsSelectionMode(false);
        setSelectedPaperIds(new Set());
    };

    const handleAddPapers = async () => {
        if (!activeFolderId) return;

        // 批量更新论文的 project_id
        try {
            await Promise.all(
                Array.from(papersToAddSelected).map(paperId =>
                    updatePaper(paperId, { project_id: activeFolderId })
                )
            );
            // 前端同步更新
            setArchivePapers(prev => prev.map(p => {
                if (papersToAddSelected.has(p.id)) {
                    return { ...p, folderId: activeFolderId };
                }
                return p;
            }));
        } catch (err) {
            console.error('添加论文失败:', err);
            alert('添加论文失败，请稍后重试');
        }

        setIsAddModalOpen(false);
        setPapersToAddSelected(new Set());
    };

    const togglePaperSelection = (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        const newSet = new Set(selectedPaperIds);
        if (newSet.has(id)) {
            newSet.delete(id);
        } else {
            newSet.add(id);
        }
        setSelectedPaperIds(newSet);
    };

    const toggleAddPaperSelection = (id: string) => {
        const newSet = new Set(papersToAddSelected);
        if (newSet.has(id)) {
            newSet.delete(id);
        } else {
            newSet.add(id);
        }
        setPapersToAddSelected(newSet);
    };

    const handleExitFolder = () => {
        setActiveFolderId(null);
        setIsSelectionMode(false);
        setSelectedPaperIds(new Set());
        setIsBatchDeleteConfirming(false);
        setIsMoveModalOpen(false);
        setIsAddModalOpen(false);
    };

    // Helper to render specific content for Profile Modal
    const renderSettingsContent = () => {
        switch (activeSettingTab) {
            case 'general':
                return (
                    <div className="space-y-8 max-w-lg animate-fade-in-up">
                        {/* Profile Picture & Name */}
                        <div>
                            <label className="block text-sm font-bold text-gray-700 mb-4 font-sans">个人资料</label>
                            <div className="flex items-center gap-6">
                                <div
                                    className="relative group cursor-pointer w-20 h-20"
                                    onClick={() => fileInputRef.current?.click()}
                                >
                                    <div className="w-full h-full rounded-full bg-gray-100 overflow-hidden border-2 border-white shadow-md">
                                        {tempProfile.avatar ? (
                                            <img src={tempProfile.avatar} alt="Avatar" className="w-full h-full object-cover" />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center bg-primary/10 text-primary font-bold text-xl">
                                                {tempProfile.name.charAt(0).toUpperCase()}
                                            </div>
                                        )}
                                    </div>
                                    <div className="absolute inset-0 bg-black/40 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                        {isAvatarUploading ? (
                                            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                                        ) : (
                                            <Icon name="upload" className="text-white" />
                                        )}
                                    </div>
                                    <input
                                        type="file"
                                        ref={fileInputRef}
                                        onChange={handleAvatarUpload}
                                        accept="image/*"
                                        className="hidden"
                                    />
                                </div>
                                <div className="flex-1 space-y-3">
                                    <div className="flex flex-col gap-1">
                                        <label className="text-xs text-gray-500 font-bold uppercase">显示名称</label>
                                        <input
                                            type="text"
                                            value={tempProfile.name}
                                            onChange={(e) => setTempProfile({ ...tempProfile, name: e.target.value })}
                                            className="w-full border-gray-300 rounded-lg text-sm focus:ring-primary focus:border-primary px-3 py-2 bg-gray-50 focus:bg-white transition-colors"
                                        />
                                    </div>
                                    <p className="text-xs text-gray-400">仅用于显示，不作为登录凭证。</p>
                                </div>
                            </div>
                        </div>

                        {/* Notifications */}
                        <div className="border-t border-gray-100 pt-6">
                            <label className="block text-sm font-bold text-gray-700 mb-4 font-sans">通知偏好</label>
                            <div className="space-y-4">
                                <div className="flex items-start gap-3 p-3 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer border border-transparent hover:border-gray-100">
                                    <input type="checkbox" defaultChecked className="mt-1 rounded text-primary focus:ring-primary border-gray-300" />
                                    <div>
                                        <div className="text-sm font-bold text-ink">功能更新</div>
                                        <p className="text-xs text-gray-500 mt-0.5">第一时间获取新功能上线通知。</p>
                                    </div>
                                </div>
                                <div className="flex items-start gap-3 p-3 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer border border-transparent hover:border-gray-100">
                                    <input type="checkbox" defaultChecked className="mt-1 rounded text-primary focus:ring-primary border-gray-300" />
                                    <div className="flex-1">
                                        <div className="flex items-center gap-2">
                                            <div className="text-sm font-bold text-ink">研读周报</div>
                                            <span className="text-[10px] font-bold bg-primary/10 text-primary px-1.5 py-0.5 rounded border border-primary/20 uppercase">Coming Soon</span>
                                        </div>
                                        <p className="text-xs text-gray-500 mt-0.5">每周一发送您的阅读进度与洞察汇总。</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            case 'account':
                return (
                    <div className="space-y-8 max-w-lg animate-fade-in-up">
                        {/* Account Info */}
                        <div>
                            <label className="block text-sm font-bold text-gray-700 mb-4 font-sans">登录账号</label>
                            <div className="flex flex-col gap-1">
                                <input type="email" value={tempProfile.email} disabled className="w-full border-gray-200 rounded-lg text-sm bg-gray-100 text-gray-500 px-3 py-2 cursor-not-allowed" />
                                <p className="text-xs text-gray-400 mt-1">如需更改绑定邮箱，请联系管理员。</p>
                            </div>
                        </div>

                        {/* Password */}
                        <div className="border-t border-gray-100 pt-6">
                            <label className="block text-sm font-bold text-gray-700 mb-4 font-sans">安全设置</label>

                            {/* 密码错误/成功提示 */}
                            {passwordError && (
                                <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg text-sm mb-4">
                                    {passwordError}
                                </div>
                            )}
                            {passwordSuccess && (
                                <div className="bg-green-50 border border-green-200 text-green-700 px-3 py-2 rounded-lg text-sm mb-4">
                                    {passwordSuccess}
                                </div>
                            )}

                            <div className="space-y-4">
                                <div className="flex flex-col gap-1">
                                    <label className="text-xs text-gray-500 font-bold uppercase">当前密码</label>
                                    <div className="relative">
                                        <input
                                            type={showCurrentPassword ? "text" : "password"}
                                            placeholder="••••••••"
                                            value={passwordForm.currentPassword}
                                            onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
                                            className="w-full border-gray-300 rounded-lg text-sm focus:ring-primary focus:border-primary px-3 py-2 pr-10"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-primary transition-colors"
                                        >
                                            <Icon name={showCurrentPassword ? "visibility_off" : "visibility"} className="text-lg" />
                                        </button>
                                    </div>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <label className="text-xs text-gray-500 font-bold uppercase">新密码</label>
                                    <div className="relative">
                                        <input
                                            type={showNewPassword ? "text" : "password"}
                                            placeholder="设置新密码"
                                            value={passwordForm.newPassword}
                                            onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                                            className="w-full border-gray-300 rounded-lg text-sm focus:ring-primary focus:border-primary px-3 py-2 pr-10"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowNewPassword(!showNewPassword)}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-primary transition-colors"
                                        >
                                            <Icon name={showNewPassword ? "visibility_off" : "visibility"} className="text-lg" />
                                        </button>
                                    </div>
                                    <p className="text-xs text-gray-400">密码需包含大小写字母和数字，至少6位</p>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <label className="text-xs text-gray-500 font-bold uppercase">确认新密码</label>
                                    <div className="relative">
                                        <input
                                            type={showConfirmPassword ? "text" : "password"}
                                            placeholder="再次输入新密码"
                                            value={passwordForm.confirmPassword}
                                            onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                                            className="w-full border-gray-300 rounded-lg text-sm focus:ring-primary focus:border-primary px-3 py-2 pr-10"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-primary transition-colors"
                                        >
                                            <Icon name={showConfirmPassword ? "visibility_off" : "visibility"} className="text-lg" />
                                        </button>
                                    </div>
                                </div>
                                <button onClick={() => navigate('/reset-password')} className="mt-2 text-sm text-primary font-bold hover:underline self-start">忘记密码?</button>
                            </div>
                        </div>
                    </div>
                );
            case 'billing':
                return (
                    <div className="space-y-8 animate-fade-in-up">
                        {/* Current Plan */}
                        <div>
                            <label className="block text-sm font-bold text-gray-700 mb-4 font-sans">当前订阅</label>
                            <div className="bg-gradient-to-br from-primary/5 to-primary/10 rounded-xl p-6 border border-primary/20 relative overflow-hidden">
                                <div className="absolute right-0 top-0 p-4 opacity-10">
                                    <Icon name="verified" className="text-8xl text-primary" />
                                </div>
                                <div className="relative z-10">
                                    <div className="flex items-center gap-2 mb-2">
                                        <span className="bg-primary text-white text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">Current</span>
                                        <h3 className="text-xl font-bold text-primary font-display">Scholar Pro (Beta)</h3>
                                    </div>
                                    <div className="text-3xl font-bold text-ink mb-1">Free</div>
                                    <p className="text-sm text-gray-600 mb-4">Limited time offer for early adopters.</p>
                                    <div className="flex flex-col gap-2 mb-6">
                                        <div className="flex items-center gap-2 text-sm text-gray-700">
                                            <Icon name="check_circle" className="text-primary text-[16px]" />
                                            <span>Unlimited Projects</span>
                                        </div>
                                        <div className="flex items-center gap-2 text-sm text-gray-700">
                                            <Icon name="check_circle" className="text-primary text-[16px]" />
                                            <span>Advanced AI Insights</span>
                                        </div>
                                    </div>
                                    <button className="bg-white text-primary border border-primary/20 px-4 py-2 rounded-lg text-sm font-bold shadow-sm hover:bg-primary/5 transition-colors">
                                        Manage Subscription
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Available Plans */}
                        <div className="border-t border-gray-100 pt-6">
                            <label className="block text-sm font-bold text-gray-700 mb-4 font-sans">升级方案</label>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {/* Plan A */}
                                <div className="border border-gray-200 rounded-xl p-5 hover:border-primary/50 transition-colors cursor-pointer group bg-white">
                                    <div className="flex justify-between items-start mb-2">
                                        <h4 className="font-bold text-ink">Researcher Plus</h4>
                                        <Icon name="radio_button_unchecked" className="text-gray-300 group-hover:text-primary transition-colors" />
                                    </div>
                                    <div className="text-2xl font-bold text-ink mb-2">$9.9<span className="text-sm text-gray-400 font-normal">/mo</span></div>
                                    <p className="text-xs text-gray-500 leading-relaxed">For power users needing API access and team collaboration features.</p>
                                </div>
                                {/* Plan B */}
                                <div className="border border-gray-200 rounded-xl p-5 hover:border-primary/50 transition-colors cursor-pointer group bg-white opacity-60">
                                    <div className="flex justify-between items-start mb-2">
                                        <h4 className="font-bold text-ink">Lab Enterprise</h4>
                                        <span className="bg-gray-100 text-gray-500 text-[10px] px-1.5 py-0.5 rounded font-bold uppercase">Coming Soon</span>
                                    </div>
                                    <div className="text-2xl font-bold text-ink mb-2">Contact</div>
                                    <p className="text-xs text-gray-500 leading-relaxed">Custom solutions for research labs and universities.</p>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            default:
                return null;
        }
    };

    // --- Render Views ---

    return (
        <div className="h-screen bg-background-light flex flex-col relative overflow-hidden">
            <style>{`
        /* Skeleton loading animation */
        @keyframes skeleton-pulse {
            0% { opacity: 1; }
            50% { opacity: 0.4; }
            100% { opacity: 1; }
        }

        /* Inertia Lag Animation (Physics-based follow) */
        @keyframes inertiaLag {
          0% { transform: rotate(0deg); }
          25% { transform: rotate(4deg); }   /* Inertia Lag: Moves opposite/behind motion initially */
          50% { transform: rotate(-3deg); }  /* Spring Back Overshoot */
          75% { transform: rotate(1deg); }   /* Dampen */
          100% { transform: rotate(0deg); }  /* Settle */
        }
        
        @keyframes subtleBreathing {
            0%, 100% { transform: rotate(0deg); }
            50% { transform: rotate(1deg); }
        }


      `}</style>

            {/* Texture Overlay */}
            <div className="absolute inset-0 pointer-events-none bg-paper-noise opacity-30 z-0"></div>

            {/* Header */}
            <header className="z-40 w-full px-6 py-4 flex items-center justify-between fixed top-0 left-0 bg-background-light/80 backdrop-blur-md h-20 transition-all border-b border-primary/5">
                <div className="pointer-events-auto">
                    <Logo onClick={handleExitFolder} size="md" />
                </div>

                {/* Search Bar & Autocomplete */}
                <div ref={searchContainerRef} className="pointer-events-auto absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50">
                    <div className="relative">
                        <div className={`bg-white/90 shadow-sm rounded-full px-2 py-1.5 flex items-center gap-2 border border-black/5 max-w-xl overflow-hidden transition-all duration-300 hover:shadow-md ${isSearchFocused ? 'shadow-md ring-2 ring-primary/10 bg-white' : ''}`}>
                            <div className="flex items-center gap-2 px-3">
                                <Icon name="search" className="text-gray-400 text-lg" />
                                <input
                                    ref={searchInputRef}
                                    type="text"
                                    placeholder="搜索您的论文"
                                    value={searchQuery}
                                    onChange={(e) => {
                                        setSearchQuery(e.target.value);
                                        if (!isSearchFocused) setIsSearchFocused(true);
                                    }}
                                    onFocus={() => setIsSearchFocused(true)}
                                    className="bg-transparent border-none focus:ring-0 text-sm w-48 md:w-64 placeholder-gray-400 text-ink p-0 font-medium font-sans"
                                />
                            </div>
                            <div className="flex items-center gap-1 pl-1 border-l border-gray-200">
                                <button
                                    type="button"
                                    onClick={handleConsultClick}
                                    onMouseDown={(e) => e.preventDefault()}
                                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-primary text-white text-sm font-bold font-sans hover:bg-primary-dark transition-colors shadow-sm active:translate-y-px"
                                >
                                    <span>查阅</span>
                                </button>
                            </div>
                        </div>

                        {/* Suggestions Dropdown */}
                        {isSearchFocused && searchQuery && (
                            <div className="absolute top-full left-0 w-full mt-2 bg-white/95 backdrop-blur-md rounded-xl shadow-[0_20px_50px_rgba(0,0,0,0.15)] border border-gray-100/50 overflow-hidden animate-fade-in-up origin-top z-50">
                                {filteredSuggestions.length > 0 ? (
                                    <div className="py-2">
                                        <div className="px-4 py-2 text-[10px] font-bold text-gray-400 uppercase tracking-widest font-sans">
                                            找到 {filteredSuggestions.length} 篇相关论文
                                        </div>
                                        {filteredSuggestions.map(paper => (
                                            <div
                                                key={paper.id}
                                                className="px-4 py-3 hover:bg-gray-50 cursor-pointer flex items-center gap-3 border-b border-gray-50 last:border-0 transition-colors"
                                                onClick={() => handleSearchSelect(paper.id)}
                                            >
                                                <div className="w-8 h-8 rounded bg-primary/5 flex items-center justify-center text-primary border border-primary/10 shrink-0">
                                                    <Icon name="article" className="text-lg" />
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <h4 className="text-sm font-bold text-ink truncate font-display">{paper.title}</h4>
                                                    <p className="text-xs text-gray-500 truncate font-sans">{paper.authors}</p>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="px-4 py-6 text-center text-gray-400 text-sm font-sans flex flex-col items-center">
                                        <Icon name="search_off" className="text-2xl mb-2 opacity-50" />
                                        <span>未找到相关论文</span>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-4 pointer-events-auto">
                    <button
                        onClick={() => { setIsNotificationOpen(true); setSelectedNotification(null); }}
                        className="w-10 h-10 rounded-full bg-white shadow-sm border border-gray-200 flex items-center justify-center text-gray-600 hover:text-primary transition-colors"
                    >
                        <div className="relative">
                            <Icon name="notifications" />
                            {notifications.filter(n => !n.is_read).length > 0 && (
                                <div className="absolute -top-1 -right-1 min-w-[18px] h-[18px] bg-accent rounded-full border-2 border-white flex items-center justify-center">
                                    <span className="text-[10px] font-bold text-white leading-none">{notifications.filter(n => !n.is_read).length}</span>
                                </div>
                            )}
                        </div>
                    </button>
                    <div
                        onClick={handleOpenProfile}
                        className="w-10 h-10 rounded-full bg-gray-200 border-2 border-white shadow-md cursor-pointer overflow-hidden hover:scale-105 transition-transform"
                    >
                        {userProfile.avatar ? (
                            <img src={userProfile.avatar} alt="Profile" className="w-full h-full object-cover" />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center bg-primary/10 text-primary font-bold text-sm">
                                {userProfile.name.charAt(0).toUpperCase()}
                            </div>
                        )}
                    </div>
                </div>
            </header>

            {/* Main Content Area */}
            <main className="flex-1 w-full h-full pt-20 z-10 overflow-y-auto scroll-smooth">

                {/* === VIEW 1: ACTIVE FOLDER DETAIL VIEW === */}
                {activeFolderId && activeFolder ? (
                    <div className="w-full flex flex-col gap-0 pb-20 animate-fade-in-up">
                        {/* Folder Header - Updated to use full theme color */}
                        <section className="w-full px-6 md:px-12 2xl:px-24 py-8 md:py-10 border-b border-[#e5e0db] relative transition-all duration-500 ease-in-out shadow-sm"
                            style={{
                                background: `linear-gradient(to bottom right, ${activeFolder.gradientFrom}, ${activeFolder.gradientTo})`
                            }}
                        >
                            <div className="flex flex-col gap-6 relative z-10 max-w-full">
                                {/* Breadcrumb / Back */}
                                <div className="flex items-center gap-2 text-sm font-bold font-sans tracking-wide text-white/60">
                                    <button onClick={handleExitFolder} className="hover:text-white flex items-center gap-1 transition-colors">
                                        <Icon name="arrow_back" className="text-base" />
                                        工作台
                                    </button>
                                    <span>/</span>
                                    <span className="text-white">{activeFolder.title}</span>
                                </div>

                                <div className="flex items-end justify-between flex-wrap gap-4">
                                    <div className="flex items-center gap-4">
                                        <div className="w-16 h-16 rounded-lg flex items-center justify-center shadow-inner bg-white/20 backdrop-blur-sm border border-white/20 text-white">
                                            <Icon name="folder_open" className="text-3xl" />
                                        </div>
                                        <div>
                                            <h1 className="text-4xl font-display font-bold text-white mb-1 drop-shadow-sm">{activeFolder.title}</h1>
                                            <p className="text-white/80 font-sans">{activeFolder.subtitle} • {currentPapers.length} 篇文献</p>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-3">
                                        {isSelectionMode ? (
                                            <div className="flex items-center gap-3 animate-fade-in-up">
                                                <span className="text-sm font-bold text-white mr-2 font-sans drop-shadow-md hidden sm:inline-block">已选 {selectedPaperIds.size} 项</span>

                                                {/* Move Button */}
                                                <button
                                                    onClick={() => setIsMoveModalOpen(true)}
                                                    className="px-4 h-9 rounded-lg bg-white/20 border border-white/30 text-white font-bold text-sm hover:bg-white/30 transition-colors flex items-center gap-2 font-sans backdrop-blur-sm"
                                                >
                                                    <Icon name="drive_file_move" className="text-lg" />
                                                    <span>移动</span>
                                                </button>

                                                {/* Delete Button with 2-step confirmation */}
                                                <button
                                                    onClick={handleBatchDelete}
                                                    className={`px-4 h-9 rounded-lg border font-bold text-sm transition-all flex items-center gap-2 font-sans backdrop-blur-sm ${isBatchDeleteConfirming
                                                        ? 'bg-red-600 border-red-500 text-white shadow-md'
                                                        : 'bg-white/20 border-white/30 text-white hover:bg-red-600/80 hover:border-red-500'
                                                        }`}
                                                >
                                                    <Icon name="delete" className="text-lg" />
                                                    <span>{isBatchDeleteConfirming ? '确认' : '删除'}</span>
                                                </button>

                                                <div className="w-px h-6 bg-white/20 mx-1"></div>

                                                <button
                                                    onClick={() => { setIsSelectionMode(false); setSelectedPaperIds(new Set()); setIsBatchDeleteConfirming(false); }}
                                                    className="px-4 h-9 rounded-lg bg-white/10 border border-white/20 text-white font-bold text-sm hover:bg-white/20 transition-colors font-sans backdrop-blur-sm"
                                                >
                                                    取消
                                                </button>
                                            </div>
                                        ) : (
                                            <div className="flex items-center gap-3 animate-fade-in-up">
                                                {/* Add Paper Button - New Feature */}
                                                <button
                                                    onClick={() => setIsAddModalOpen(true)}
                                                    className="px-4 h-9 rounded-lg bg-white/20 border border-white/30 text-white font-bold text-sm hover:bg-white/30 transition-colors flex items-center gap-2 font-sans backdrop-blur-sm"
                                                >
                                                    <Icon name="add_circle" className="text-lg" />
                                                    <span>添加论文</span>
                                                </button>

                                                <button
                                                    onClick={() => setIsSelectionMode(true)}
                                                    className="px-4 h-9 rounded-lg bg-white/10 border border-white/20 text-white font-bold text-sm hover:bg-white/20 transition-colors flex items-center gap-2 font-sans backdrop-blur-sm"
                                                >
                                                    <Icon name="checklist" className="text-lg" />
                                                    <span>批量管理</span>
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                            {/* Background decoration matching folder */}
                            <div className="absolute right-0 top-0 w-1/2 h-full opacity-20 pointer-events-none bg-paper-noise mix-blend-overlay"></div>
                        </section>

                        {/* Folder Content Grid */}
                        <section className="w-full px-6 md:px-12 2xl:px-24 py-10 relative">
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-8 lg:gap-10">

                                {/* 1. New Paper Button (Styled to Match Parchment Theme) */}
                                <div
                                    onClick={handleOpenCreatePaperModal}
                                    className="aspect-[3/4] border-2 border-dashed bg-[#fffff0]/40 border-[#a0522d]/40 rounded-r-lg rounded-l-[2px] flex flex-col items-center justify-center cursor-pointer transition-all duration-300 group hover:bg-[#fffff0]/60 hover:-translate-y-[5px] hover:shadow-[0_12px_24px_rgba(160,82,45,0.15)]"
                                >
                                    <div className="flex flex-col items-center gap-2 opacity-60 group-hover:opacity-100 transition-opacity text-[#a0522d]">
                                        <div className="w-12 h-12 rounded-full flex items-center justify-center bg-[#a0522d]/10">
                                            <Icon name="add" className="text-2xl" />
                                        </div>
                                        <span className="text-xs font-sans font-bold tracking-widest uppercase mt-1">新建论文</span>
                                    </div>
                                </div>

                                {/* 2. Papers in Folder */}
                                {isLoadingPapers && currentPapers.length === 0 && Array.from({ length: 6 }).map((_, i) => (
                                    <PaperCardSkeleton key={`skel-folder-paper-${i}`} delay={i * 0.1} />
                                ))}
                                {currentPapers.map((paper) => (
                                    <div
                                        key={paper.id}
                                        onClick={(e) => {
                                            if (isSelectionMode) togglePaperSelection(e, paper.id);
                                            else navigate(`/reader/${paper.id}`, { state: { paperTitle: paper.title } });
                                        }}
                                        className={`group relative aspect-[3/4] ${getPaperStyle()} rounded-r-lg rounded-l-[2px] shadow-[2px_4px_16px_rgba(0,0,0,0.08)] transform transition-all duration-300 border-l-[6px] overflow-hidden flex flex-col
                                    ${isSelectionMode && selectedPaperIds.has(paper.id) ? 'scale-95 ring-4 ring-offset-2 ring-primary/40' : 'hover:-translate-y-[5px] hover:shadow-[0_12px_24px_rgba(0,0,0,0.1)]'}
                                    ${!isSelectionMode ? 'cursor-pointer' : 'cursor-default'}
                                `}
                                    >
                                        {isSelectionMode ? (
                                            <div className="absolute top-3 left-3 z-30">
                                                <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${selectedPaperIds.has(paper.id) ? 'bg-primary border-primary' : 'bg-white border-gray-300'}`}>
                                                    {selectedPaperIds.has(paper.id) && <Icon name="check" className="text-white text-sm font-bold" />}
                                                </div>
                                            </div>
                                        ) : (
                                            <button
                                                onClick={(e) => handleOpenEditPaperModal(e, paper)}
                                                className="absolute top-3 left-3 z-30 w-8 h-8 rounded-full bg-white/50 hover:bg-white border border-transparent hover:border-gray-200 flex items-center justify-center transition-all shadow-sm backdrop-blur-sm"
                                            >
                                                <Icon name="more_horiz" className="text-gray-500 hover:text-ink text-lg" />
                                            </button>
                                        )}



                                        <div className="p-6 h-full flex flex-col relative z-0">
                                            <div className="absolute inset-0 bg-paper-noise opacity-50 pointer-events-none mix-blend-multiply"></div>

                                            <div className="flex-1 flex flex-col items-center justify-center text-center mt-8">
                                                <h3 className="font-display font-bold text-xl leading-snug text-ink mb-3 line-clamp-3 group-hover:text-primary transition-colors">{paper.title}</h3>
                                                {paper.authors && (
                                                    <>
                                                        <div className="w-8 h-0.5 mb-3 opacity-30 bg-[#a0522d]"></div>
                                                        <p className="text-sm text-gray-500 italic font-display line-clamp-2">{paper.authors}</p>
                                                    </>
                                                )}
                                            </div>
                                            <div className="mt-auto pt-4 border-t border-black/5 flex justify-between items-center text-[10px] text-gray-400 font-bold font-sans uppercase tracking-wider">
                                                <span className="bg-black/5 px-2 py-1 rounded mix-blend-multiply">{paper.type}</span>
                                                <span>{paper.year}</span>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </section>
                    </div>
                ) : (
                    /* === VIEW 2: DEFAULT DASHBOARD VIEW === */
                    <div className="w-full flex flex-col gap-0 pb-20">

                        {/* Section 1: Current Focus */}
                        <section className="w-full px-6 md:px-12 2xl:px-24 py-8 md:py-10 border-b border-[#e5e0db] bg-[#f2ede9]/50">
                            <div className="flex justify-between items-end mb-6">
                                <h2 className="text-xl font-bold text-primary italic opacity-90 flex items-center gap-2 font-display">
                                    <Icon name="folder_special" className="text-2xl" />
                                    文献归档
                                </h2>
                                <span className="text-sm font-medium text-gray-500 font-sans bg-white/50 px-3 py-1 rounded-full border border-gray-200">
                                    {folders.length} 个归档
                                </span>
                            </div>

                            <div className="w-full">
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-6">

                                    {/* New Project Button */}
                                    <div
                                        onClick={handleOpenCreateProjectModal}
                                        className="group relative w-full aspect-[3/2] rounded-r-2xl rounded-l-sm cursor-pointer flex flex-col items-center justify-center hover:-translate-y-2 hover:shadow-xl transition-all duration-300 bg-white/40 backdrop-blur-sm border-y border-r border-[#C19A6B]/20 overflow-hidden"
                                        style={{
                                            borderLeftWidth: '12px',
                                            borderLeftColor: 'rgba(193, 154, 107, 0.15)'
                                        }}
                                    >
                                        <div className="absolute inset-0 bg-paper-noise opacity-30 pointer-events-none"></div>
                                        <div className="absolute inset-2 md:inset-3 border-2 border-dashed border-[#C19A6B]/30 rounded-r-xl rounded-l-sm flex items-center justify-center group-hover:border-[#C19A6B] group-hover:bg-[#C19A6B]/5 transition-all">
                                            <div className="flex flex-col items-center gap-2 text-[#C19A6B]/60 group-hover:text-[#C19A6B] transition-colors">
                                                <div className="w-12 h-12 rounded-full bg-[#C19A6B]/10 flex items-center justify-center border border-[#C19A6B]/10 group-hover:border-[#C19A6B]/30 transition-colors">
                                                    <Icon name="add" className="text-2xl" />
                                                </div>
                                                <span className="text-xs font-sans font-bold tracking-widest uppercase">新建项目</span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Existing Folders */}
                                    {isLoadingPapers && folders.length === 0 && Array.from({ length: 3 }).map((_, i) => (
                                        <div key={`skel-folder-${i}`} className="w-full aspect-[3/2] rounded-r-2xl rounded-l-sm overflow-hidden" style={{
                                            background: 'linear-gradient(135deg, rgba(193,154,107,0.15), rgba(193,154,107,0.08))',
                                            borderLeftWidth: '12px', borderLeftColor: 'rgba(193,154,107,0.15)',
                                            animation: 'skeleton-pulse 1.5s ease-in-out infinite',
                                        }}>
                                            <div className="p-6 h-full flex flex-col justify-between">
                                                <div style={{ width: '60%', height: 20, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.06)' }} />
                                                <div style={{ width: '40%', height: 14, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.04)' }} />
                                            </div>
                                        </div>
                                    ))}
                                    {folders.map(folder => (
                                        <div
                                            key={folder.id}
                                            onClick={() => setActiveFolderId(folder.id)}
                                            className="group relative w-full aspect-[3/2] rounded-r-2xl rounded-l-sm transform hover:-translate-y-2 hover:shadow-2xl transition-all duration-300 cursor-pointer flex flex-col justify-between shadow-[5px_5px_15px_rgba(0,0,0,0.15)] overflow-hidden"
                                            style={{
                                                background: `linear-gradient(to bottom right, ${folder.gradientFrom}, ${folder.gradientTo})`,
                                                borderLeftWidth: '12px',
                                                borderLeftColor: folder.borderColor
                                            }}
                                        >
                                            <div className="absolute inset-0 bg-paper-noise opacity-20 pointer-events-none"></div>
                                            <div className="p-6 relative z-10 h-full flex flex-col">
                                                <div className="w-full bg-[#f0e6dd] p-4 shadow-lg rounded-sm border border-black/5 transform rotate-1 group-hover:rotate-0 transition-transform duration-500">
                                                    <h3 className="font-display font-bold text-2xl leading-tight" style={{ color: folder.textColor || '#171412' }}>{folder.title}</h3>
                                                    <div className="text-xs text-gray-500 mt-2 font-sans uppercase tracking-wider flex items-center justify-between min-h-[1.5em]">
                                                        <span>{folder.subtitle}</span>
                                                        <button
                                                            onClick={(e) => handleOpenEditProjectModal(e, folder)}
                                                            className="w-6 h-6 rounded-full hover:bg-black/5 flex items-center justify-center transition-colors"
                                                        >
                                                            <Icon name="more_horiz" />
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className="mt-auto pl-1">
                                                    <div className="flex items-center gap-2 mb-2 text-white/90">
                                                        <Icon name="folder_open" className="text-lg" />
                                                        <span className="text-sm font-medium font-sans">{archivePapers.filter(p => p.folderId === folder.id).length} 项</span>
                                                    </div>
                                                    {/* Decorative Bar - Static & Full Width */}
                                                    <div className="w-full mt-3 h-1.5 bg-[#d4a76a] rounded-full opacity-80 shadow-sm"></div>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </section>

                        {/* Section 2: Library Grid (Global View) */}
                        <section className="w-full px-6 md:px-12 2xl:px-24 py-10 relative">
                            <div className="flex justify-between items-end mb-8 sticky top-0 z-10 bg-background-light/95 backdrop-blur py-2 -mt-2">
                                <h2 className="text-xl font-bold text-ink flex items-center gap-2 font-display">
                                    <Icon name="library_books" className="text-2xl text-gray-400" />
                                    论文集合
                                </h2>

                                {/* Batch Management Toolbar or Info */}
                                {isSelectionMode ? (
                                    <div className="flex items-center gap-3 animate-fade-in-up">
                                        <span className="text-sm font-bold text-gray-600 mr-2 font-sans hidden sm:inline-block">已选 {selectedPaperIds.size} 项</span>

                                        {/* Move Button */}
                                        <button
                                            onClick={() => setIsMoveModalOpen(true)}
                                            className="px-4 h-9 rounded-lg bg-white border border-gray-200 text-gray-600 font-bold text-sm hover:bg-gray-50 transition-colors flex items-center gap-2 font-sans"
                                        >
                                            <Icon name="drive_file_move" className="text-lg" />
                                            <span>移动</span>
                                        </button>

                                        {/* Delete Button */}
                                        <button
                                            onClick={handleBatchDelete}
                                            className={`px-4 h-9 rounded-lg border font-bold text-sm transition-all flex items-center gap-2 font-sans ${isBatchDeleteConfirming
                                                ? 'bg-red-500 border-red-500 text-white shadow-md'
                                                : 'bg-white border-gray-200 text-red-500 hover:bg-red-50 hover:border-red-100'
                                                }`}
                                        >
                                            <Icon name="delete" className="text-lg" />
                                            <span>{isBatchDeleteConfirming ? '确认' : '删除'}</span>
                                        </button>

                                        <div className="w-px h-6 bg-gray-300 mx-1"></div>

                                        <button
                                            onClick={() => { setIsSelectionMode(false); setSelectedPaperIds(new Set()); setIsBatchDeleteConfirming(false); }}
                                            className="px-4 h-9 rounded-lg bg-gray-100 border border-transparent text-gray-500 font-bold text-sm hover:bg-gray-200 transition-colors font-sans"
                                        >
                                            取消
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex items-center bg-white border border-gray-200 rounded-lg shadow-sm p-1">
                                        <span className="px-3 py-1.5 text-xs font-bold text-gray-400 font-sans flex items-center gap-1.5 border-r border-gray-100 select-none">
                                            <Icon name="description" className="text-[14px]" />
                                            {archivePapers.length} 篇
                                        </span>
                                        <button
                                            onClick={() => setIsSelectionMode(true)}
                                            className="px-3 py-1.5 rounded-md text-gray-600 font-bold text-xs hover:bg-gray-50 hover:text-primary transition-all flex items-center gap-1.5 font-sans group"
                                        >
                                            <Icon name="checklist" className="text-[16px] text-gray-400 group-hover:text-primary transition-colors" />
                                            <span>批量管理</span>
                                        </button>
                                    </div>
                                )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-8 lg:gap-10">
                                <div
                                    onClick={handleOpenCreatePaperModal}
                                    className="aspect-[3/4] border-2 border-dashed bg-[#fffff0]/40 border-[#a0522d]/40 rounded-r-lg rounded-l-[2px] flex flex-col items-center justify-center cursor-pointer transition-all duration-300 group hover:bg-[#fffff0]/60 hover:-translate-y-[5px] hover:shadow-[0_12px_24px_rgba(160,82,45,0.15)]"
                                >
                                    <div className="flex flex-col items-center gap-2 text-[#a0522d]/60 group-hover:text-[#a0522d] transition-colors">
                                        <div className="w-12 h-12 rounded-full bg-[#a0522d]/10 flex items-center justify-center">
                                            <Icon name="add" className="text-2xl" />
                                        </div>
                                        <span className="text-xs font-sans font-bold tracking-widest uppercase mt-1">新建论文</span>
                                    </div>
                                </div>

                                {isLoadingPapers && archivePapers.length === 0 && Array.from({ length: 6 }).map((_, i) => (
                                    <PaperCardSkeleton key={`skel-paper-${i}`} delay={i * 0.1} />
                                ))}
                                {archivePapers.map((paper) => {
                                    const styleClass = getPaperStyle();
                                    return (
                                        <div
                                            key={paper.id}
                                            onClick={(e) => {
                                                if (isSelectionMode) togglePaperSelection(e, paper.id);
                                                else navigate(`/reader/${paper.id}`, { state: { paperTitle: paper.title } });
                                            }}
                                            className={`group relative aspect-[3/4] ${styleClass} rounded-r-lg rounded-l-[2px] shadow-[2px_4px_16px_rgba(0,0,0,0.08)] transform transition-all duration-300 border-l-[6px] overflow-hidden flex flex-col
                                    ${isSelectionMode && selectedPaperIds.has(paper.id) ? 'scale-95 ring-4 ring-offset-2 ring-primary/40' : 'hover:-translate-y-[5px] hover:shadow-[0_12px_24px_rgba(160,82,45,0.15)]'}
                                    ${!isSelectionMode ? 'cursor-pointer' : 'cursor-default'}
                                `}
                                        >
                                            {isSelectionMode ? (
                                                <div className="absolute top-3 left-3 z-30">
                                                    <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${selectedPaperIds.has(paper.id) ? 'bg-primary border-primary' : 'bg-white border-gray-300'}`}>
                                                        {selectedPaperIds.has(paper.id) && <Icon name="check" className="text-white text-sm font-bold" />}
                                                    </div>
                                                </div>
                                            ) : (
                                                <button
                                                    onClick={(e) => handleOpenEditPaperModal(e, paper)}
                                                    className="absolute top-3 left-3 z-30 w-8 h-8 rounded-full bg-white/50 hover:bg-white border border-transparent hover:border-gray-200 flex items-center justify-center transition-all shadow-sm backdrop-blur-sm"
                                                >
                                                    <Icon name="more_horiz" className="text-gray-500 hover:text-ink text-lg" />
                                                </button>
                                            )}



                                            <div className="p-6 h-full flex flex-col relative z-0">
                                                <div className="absolute inset-0 bg-paper-noise opacity-50 pointer-events-none mix-blend-multiply"></div>

                                                <div className="flex-1 flex flex-col items-center justify-center text-center mt-8">
                                                    <h3 className="font-display font-bold text-xl leading-snug text-ink mb-3 line-clamp-3">{paper.title}</h3>
                                                    {paper.authors && (
                                                        <>
                                                            <div className="w-8 h-0.5 mb-3 opacity-30 bg-[#a0522d]"></div>
                                                            <p className="text-sm text-gray-500 italic font-display line-clamp-2">{paper.authors}</p>
                                                        </>
                                                    )}
                                                </div>
                                                <div className="mt-auto pt-4 border-t border-black/5 flex justify-between items-center text-[10px] text-gray-400 font-bold font-sans uppercase tracking-wider">
                                                    <span className="bg-black/5 px-2 py-1 rounded mix-blend-multiply">{paper.type}</span>
                                                    <span>{paper.year}</span>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>

                        {/* Section 3: Deleted Papers (Recycle Bin) */}
                        <section className="w-full px-6 md:px-12 2xl:px-24 py-10 relative bg-gray-50 border-t border-gray-200">
                            <div className="flex justify-between items-end mb-8 sticky top-0 z-10 bg-gray-50/95 backdrop-blur py-2 -mt-2">
                                <h2 className="text-xl font-bold text-gray-500 flex items-center gap-2 font-display">
                                    <Icon name="auto_delete" className="text-2xl" />
                                    已删除论文
                                </h2>
                                <div className="flex items-center gap-3">
                                    {deletedPapers.length > 0 && (
                                        <button
                                            onClick={handleEmptyTrash}
                                            className={`text-xs font-bold px-3 py-1.5 rounded-full border transition-all duration-200 font-sans ${isEmptyTrashConfirming
                                                ? 'bg-red-500 text-white border-red-500 hover:bg-red-600 shadow-sm'
                                                : 'text-red-500 hover:bg-red-50 border-transparent hover:border-red-100'
                                                }`}
                                        >
                                            {isEmptyTrashConfirming ? '确认清空 ?' : '清空回收站'}
                                        </button>
                                    )}
                                    <span className="text-sm font-medium text-gray-400 font-sans bg-white/50 px-3 py-1 rounded-full border border-gray-200">
                                        保留7天后自动清除
                                    </span>
                                </div>
                            </div>

                            {deletedPapers.length > 0 ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-8 lg:gap-10">
                                    {deletedPapers.map((paper) => (
                                        <div
                                            key={paper.id}
                                            className={`group relative aspect-[3/4] bg-white border border-gray-300 rounded-r-lg rounded-l-[2px] shadow-sm transform transition-all duration-300 border-l-[6px] border-l-gray-300 overflow-hidden flex flex-col grayscale opacity-80 hover:grayscale-0 hover:opacity-100 hover:shadow-md`}
                                        >
                                            {/* Deleted Overlay Actions */}
                                            <div className="absolute inset-0 bg-black/40 z-20 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-3 p-4 backdrop-blur-[1px]">
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); handleRestore(paper); }}
                                                    className="w-full py-2 bg-white text-ink text-xs font-bold rounded shadow-md hover:bg-primary hover:text-white transition-colors flex items-center justify-center gap-2 font-sans"
                                                >
                                                    <Icon name="restore_from_trash" className="text-base" />
                                                    恢复论文
                                                </button>
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); handlePermanentDelete(paper.id); }}
                                                    className="w-full py-2 bg-red-600 text-white text-xs font-bold rounded shadow-md hover:bg-red-700 transition-colors flex items-center justify-center gap-2 font-sans"
                                                >
                                                    <Icon name="delete_forever" className="text-base" />
                                                    彻底删除
                                                </button>
                                                <span className="text-[10px] text-white/80 font-mono mt-1">
                                                    删除于: {paper.deletedAt}
                                                </span>
                                            </div>

                                            <div className="p-6 h-full flex flex-col relative z-0">
                                                <div className="absolute inset-0 bg-paper-noise opacity-50 pointer-events-none mix-blend-multiply"></div>
                                                <div className="flex-1 flex flex-col items-center justify-center text-center mt-4">
                                                    <h3 className="font-display font-bold text-lg leading-snug text-gray-600 mb-3 line-clamp-3">{paper.title}</h3>
                                                    {paper.authors && (
                                                        <>
                                                            <div className="w-8 h-0.5 bg-gray-300 mb-3"></div>
                                                            <p className="text-xs text-gray-400 italic font-display line-clamp-2">{paper.authors}</p>
                                                        </>
                                                    )}
                                                </div>
                                                <div className="mt-auto pt-4 border-t border-gray-100 flex justify-between items-center text-[10px] text-gray-400 font-bold font-sans uppercase tracking-wider">
                                                    <span className="bg-gray-100 px-2 py-1 rounded">{paper.type}</span>
                                                    <span>{paper.year}</span>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="flex flex-col items-center justify-center py-16 text-gray-400">
                                    <Icon name="recycling" className="text-5xl mb-3 opacity-30" />
                                    <p className="font-sans text-sm">回收站为空</p>
                                </div>
                            )}
                        </section>
                    </div>
                )}
            </main>

            {/* --- ADD PAPERS TO FOLDER MODAL --- */}
            {isAddModalOpen && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
                    {/* Backdrop */}
                    <div
                        className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity"
                        onClick={() => setIsAddModalOpen(false)}
                    ></div>
                    <div className="bg-[#fdfbf7] w-full max-w-5xl rounded-2xl shadow-2xl p-8 border border-[#e5e0db] relative z-10 animate-fade-in-up flex flex-col max-h-[85vh]">
                        <div className="flex justify-between items-center mb-6 shrink-0">
                            <div>
                                <h3 className="font-display text-2xl font-bold text-ink">添加论文至 "{activeFolder?.title}"</h3>
                                <p className="text-sm text-gray-500 mt-1 font-sans">从您的文献集合中选择论文</p>
                            </div>
                            <button onClick={() => setIsAddModalOpen(false)} className="text-gray-400 hover:text-ink transition-colors">
                                <Icon name="close" className="text-2xl" />
                            </button>
                        </div>

                        <div className="overflow-y-auto pr-2 pb-2 flex-1">
                            {availableToAddPapers.length > 0 ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
                                    {availableToAddPapers.map(paper => (
                                        <div
                                            key={paper.id}
                                            onClick={() => toggleAddPaperSelection(paper.id)}
                                            className={`group relative aspect-[3/4] ${getPaperStyle()} rounded-r-lg rounded-l-[2px] shadow-[2px_4px_16px_rgba(0,0,0,0.08)] transform transition-all duration-300 border-l-[6px] overflow-hidden flex flex-col cursor-pointer
                                        ${papersToAddSelected.has(paper.id) ? 'scale-95 ring-4 ring-offset-2 ring-primary/40' : 'hover:-translate-y-[5px] hover:shadow-[0_12px_24px_rgba(0,0,0,0.1)]'}
                                    `}
                                        >
                                            {/* Selection Check */}
                                            <div className="absolute top-3 left-3 z-30">
                                                <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${papersToAddSelected.has(paper.id) ? 'bg-primary border-primary' : 'bg-white border-gray-300'}`}>
                                                    {papersToAddSelected.has(paper.id) && <Icon name="check" className="text-white text-sm font-bold" />}
                                                </div>
                                            </div>

                                            <div className="absolute inset-0 bg-paper-noise opacity-50 pointer-events-none mix-blend-multiply"></div>
                                            <div className="p-6 h-full flex flex-col relative z-0">
                                                <div className="flex-1 flex flex-col items-center justify-center text-center mt-4">
                                                    <h3 className="font-display font-bold text-lg leading-snug text-ink mb-3 line-clamp-3">{paper.title}</h3>
                                                    {paper.authors && (
                                                        <>
                                                            <div className="w-8 h-0.5 mb-3 opacity-30 bg-[#a0522d]"></div>
                                                            <p className="text-xs text-gray-500 italic font-display line-clamp-2">{paper.authors}</p>
                                                        </>
                                                    )}
                                                </div>
                                                <div className="mt-auto pt-4 border-t border-black/5 flex justify-between items-center text-[10px] text-gray-400 font-bold font-sans uppercase tracking-wider">
                                                    <span className="bg-black/5 px-2 py-1 rounded mix-blend-multiply">{paper.type}</span>
                                                    <span>{paper.year}</span>
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="flex flex-col items-center justify-center h-64 text-gray-400">
                                    <Icon name="library_books" className="text-4xl mb-3 opacity-50" />
                                    <p>没有可归档的论文</p>
                                    <p className="text-xs mt-2">您的所有论文均已归档</p>
                                </div>
                            )}
                        </div>

                        <div className="pt-6 mt-4 border-t border-gray-200 flex justify-end gap-3 shrink-0">
                            <button
                                onClick={() => setIsAddModalOpen(false)}
                                className="px-5 py-2.5 rounded-lg text-gray-500 font-bold font-sans text-sm hover:bg-gray-100 transition-colors"
                            >
                                取消
                            </button>
                            <button
                                onClick={handleAddPapers}
                                disabled={papersToAddSelected.size === 0}
                                className={`px-6 py-2.5 rounded-lg font-bold font-sans text-sm shadow-tactile transition-all active:translate-y-[1px]
                            ${papersToAddSelected.size > 0
                                        ? 'bg-primary text-white hover:bg-primary-dark'
                                        : 'bg-gray-200 text-gray-400 cursor-not-allowed shadow-none'}
                        `}
                            >
                                确认添加 ({papersToAddSelected.size})
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* --- CREATE NEW PAPER MODAL (PDF Upload) --- */}
            {isCreatePaperModalOpen && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
                    {/* Backdrop */}
                    <div
                        className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity"
                        onClick={() => setIsCreatePaperModalOpen(false)}
                    ></div>

                    {/* Modal Content */}
                    <div className="bg-[#fdfbf7] w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col md:flex-row relative z-10 border border-[#e5e0db] animate-fade-in-up">

                        {/* Left Column: Upload Area */}
                        <div className="w-full md:w-5/12 bg-[#f2ede9] p-8 flex flex-col items-center justify-center border-r border-[#e5e0db] relative">
                            <div className="absolute inset-0 bg-paper-noise opacity-20 pointer-events-none"></div>
                            <span className="text-[10px] font-bold font-sans uppercase tracking-widest text-gray-400 mb-6 relative z-10">论文上传</span>

                            {/* Upload Box */}
                            <div
                                onClick={() => !uploadProgress && paperFileInputRef.current?.click()}
                                className={`relative w-full aspect-[3/4] border-2 border-dashed border-[#a0522d]/30 rounded-lg flex flex-col items-center justify-center transition-all group bg-white/40 ${uploadProgress ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:bg-[#fffbf5] hover:border-[#a0522d]/60'}`}
                            >
                                <input
                                    type="file"
                                    accept=".pdf"
                                    ref={paperFileInputRef}
                                    onChange={handlePaperFileUpload}
                                    className="hidden"
                                />

                                {createPaperFormData.file ? (
                                    <div className="flex flex-col items-center gap-3 p-4 text-center">
                                        <Icon name="description" className="text-5xl text-primary" />
                                        <span className="text-sm font-bold text-ink line-clamp-2 break-all">{createPaperFormData.file.name}</span>
                                        <span className="text-xs text-gray-500 font-sans uppercase">{(createPaperFormData.file.size / 1024 / 1024).toFixed(2)} MB</span>
                                        <span className="text-xs text-primary font-bold mt-2">点击更换</span>
                                    </div>
                                ) : (
                                    <div className="flex flex-col items-center gap-3 text-gray-400 group-hover:text-primary transition-colors">
                                        <Icon name="cloud_upload" className="text-5xl opacity-50 group-hover:opacity-100" />
                                        <span className="text-xs font-bold font-sans uppercase tracking-widest mt-2">点击上传 PDF</span>
                                        <span className="text-[10px] opacity-60">最大支持 50MB</span>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Right Column: Edit Form */}
                        <div className="w-full md:w-7/12 p-8 md:p-10 flex flex-col">
                            <div className="flex justify-between items-center mb-6">
                                <h3 className="font-display text-2xl font-bold text-ink">
                                    新建论文
                                </h3>
                                <button onClick={() => setIsCreatePaperModalOpen(false)} className="text-gray-400 hover:text-ink transition-colors">
                                    <Icon name="close" className="text-2xl" />
                                </button>
                            </div>

                            <form onSubmit={handleSaveNewPaper} className="flex flex-col gap-6 flex-1">
                                {/* Title Input */}
                                <div className="flex flex-col gap-2">
                                    <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-gray-500">论文标题 <span className="text-accent">*</span></label>
                                    <input
                                        type="text"
                                        value={createPaperFormData.title}
                                        onChange={(e) => setCreatePaperFormData({ ...createPaperFormData, title: e.target.value })}
                                        placeholder="请输入论文主标题"
                                        required
                                        disabled={!!uploadProgress}
                                        className={`w-full bg-white border border-gray-200 rounded-lg px-4 py-3 font-display text-lg text-ink placeholder:text-gray-300 focus:ring-0 focus:border-primary transition-all outline-none shadow-sm ${uploadProgress ? 'opacity-70 cursor-not-allowed bg-gray-50' : ''}`}
                                    />
                                </div>

                                {/* Subtitle/Authors Input */}
                                <div className="flex flex-col gap-2">
                                    <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-gray-500">作者 / 副标题 <span className="text-gray-300 font-normal">(可选)</span></label>
                                    <input
                                        type="text"
                                        value={createPaperFormData.subtitle}
                                        onChange={(e) => setCreatePaperFormData({ ...createPaperFormData, subtitle: e.target.value })}
                                        placeholder="例如：Vaswani et al."
                                        disabled={!!uploadProgress}
                                        className={`w-full bg-white border border-gray-200 rounded-lg px-4 py-3 font-display text-base text-ink placeholder:text-gray-300 focus:ring-0 focus:border-primary transition-all outline-none shadow-sm ${uploadProgress ? 'opacity-70 cursor-not-allowed bg-gray-50' : ''}`}
                                    />
                                </div>

                                {/* Folder Selection Input */}
                                <div className="flex flex-col gap-2">
                                    <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-gray-500">
                                        所属项目 (文件夹)
                                    </label>
                                    <div className="relative">
                                        <select
                                            value={createPaperFormData.folderId}
                                            onChange={(e) => setCreatePaperFormData({ ...createPaperFormData, folderId: e.target.value })}
                                            disabled={!!uploadProgress}
                                            className={`w-full bg-white border border-gray-200 rounded-lg px-4 py-3 font-sans text-base text-ink focus:ring-0 focus:border-primary transition-all outline-none shadow-sm appearance-none bg-none ${uploadProgress ? 'opacity-70 cursor-not-allowed bg-gray-50' : 'cursor-pointer'}`}
                                        >
                                            <option value="">未归档 (My Library)</option>
                                            {folders.map(folder => (
                                                <option key={folder.id} value={folder.id}>
                                                    {folder.title}
                                                </option>
                                            ))}
                                        </select>
                                        <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                                            <Icon name="expand_more" />
                                        </div>
                                    </div>
                                </div>

                                <div className="flex-1"></div>

                                {/* Actions */}
                                <div className="mt-auto flex items-center justify-end gap-3 pt-4">
                                    <button
                                        type="button"
                                        onClick={() => setIsCreatePaperModalOpen(false)}
                                        disabled={!!uploadProgress}
                                        className={`px-5 py-2.5 rounded-lg font-bold font-sans text-sm transition-colors ${uploadProgress ? 'text-gray-300 cursor-not-allowed' : 'text-gray-500 hover:bg-gray-100'}`}
                                    >
                                        取消
                                    </button>

                                    <button
                                        type="submit"
                                        disabled={!createPaperFormData.title || !!uploadProgress}
                                        className={`px-6 py-2.5 rounded-lg font-bold font-sans text-sm shadow-tactile transition-all active:translate-y-[1px]
                                    ${createPaperFormData.title && !uploadProgress ? 'bg-primary text-white hover:bg-primary-dark' : 'bg-gray-200 text-gray-400 cursor-not-allowed shadow-none'}
                                `}
                                    >
                                        {uploadProgress ? (
                                            <span className="flex items-center gap-2">
                                                <Icon name="sync" className="animate-spin text-base" />
                                                <span>{uploadProgress}</span>
                                            </span>
                                        ) : '确认创建'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            )}

            {/* --- EDIT PAPER MODAL --- */}
            {isEditPaperModalOpen && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
                    {/* Backdrop */}
                    <div
                        className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity"
                        onClick={() => setIsEditPaperModalOpen(false)}
                    ></div>

                    {/* Modal Content */}
                    <div className="bg-[#fdfbf7] w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col md:flex-row relative z-10 border border-[#e5e0db] animate-fade-in-up">

                        {/* Left Column: Preview */}
                        <div className="w-full md:w-5/12 bg-[#f2ede9] p-8 flex flex-col items-center justify-center border-r border-[#e5e0db] relative">
                            <div className="absolute inset-0 bg-paper-noise opacity-20 pointer-events-none"></div>
                            <span className="text-[10px] font-bold font-sans uppercase tracking-widest text-gray-400 mb-6 relative z-10">实时预览</span>

                            {/* Paper Preview */}
                            <div className={`relative w-full aspect-[3/4] ${getPaperStyle()} rounded-r-lg rounded-l-[2px] shadow-[10px_10px_30px_rgba(0,0,0,0.15)] overflow-hidden flex flex-col border-l-[6px]`}>
                                <div className="absolute right-6 top-0 w-[4px] bg-accent z-20 shadow-[1px_1px_3px_rgba(0,0,0,0.2)] h-12 rounded-b-sm">
                                    <div className="absolute -bottom-1 -left-[1px] w-[6px] h-[6px] rounded-full bg-[#8B3A3C] shadow-sm"></div>
                                </div>
                                <div className="p-6 h-full flex flex-col relative z-0">
                                    <div className="absolute inset-0 bg-paper-noise opacity-50 pointer-events-none mix-blend-multiply"></div>
                                    <div className="flex-1 flex flex-col items-center justify-center text-center mt-8">
                                        <h3 className="font-display font-bold text-xl leading-snug text-ink mb-3 line-clamp-3">{editPaperFormData.title}</h3>
                                        {editPaperFormData.subtitle && (
                                            <>
                                                <div className="w-8 h-0.5 mb-3 opacity-30 bg-[#a0522d]"></div>
                                                <p className="text-sm text-gray-500 italic font-display line-clamp-2">{editPaperFormData.subtitle}</p>
                                            </>
                                        )}
                                    </div>
                                    <div className="mt-auto pt-4 border-t border-black/5 flex justify-between items-center text-[10px] text-gray-400 font-bold font-sans uppercase tracking-wider">
                                        <span className="bg-black/5 px-2 py-1 rounded mix-blend-multiply">PDF</span>
                                        <span>{new Date().getFullYear()}</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Right Column: Edit Form */}
                        <div className="w-full md:w-7/12 p-8 md:p-10 flex flex-col">
                            <div className="flex justify-between items-center mb-6">
                                <h3 className="font-display text-2xl font-bold text-ink">
                                    编辑论文信息
                                </h3>
                                <button onClick={() => setIsEditPaperModalOpen(false)} className="text-gray-400 hover:text-ink transition-colors">
                                    <Icon name="close" className="text-2xl" />
                                </button>
                            </div>

                            <form onSubmit={handleSaveEditPaper} className="flex flex-col gap-6 flex-1">
                                {/* Title Input */}
                                <div className="flex flex-col gap-2">
                                    <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-gray-500">论文标题 <span className="text-accent">*</span></label>
                                    <input
                                        type="text"
                                        value={editPaperFormData.title}
                                        onChange={(e) => setEditPaperFormData({ ...editPaperFormData, title: e.target.value })}
                                        placeholder="请输入论文主标题"
                                        required
                                        className="w-full bg-white border border-gray-200 rounded-lg px-4 py-3 font-display text-lg text-ink placeholder:text-gray-300 focus:ring-0 focus:border-primary transition-all outline-none shadow-sm"
                                    />
                                </div>

                                {/* Subtitle/Authors Input */}
                                <div className="flex flex-col gap-2">
                                    <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-gray-500">作者 / 副标题 <span className="text-gray-300 font-normal">(可选)</span></label>
                                    <input
                                        type="text"
                                        value={editPaperFormData.subtitle}
                                        onChange={(e) => setEditPaperFormData({ ...editPaperFormData, subtitle: e.target.value })}
                                        placeholder="例如：Vaswani et al."
                                        className="w-full bg-white border border-gray-200 rounded-lg px-4 py-3 font-display text-base text-ink placeholder:text-gray-300 focus:ring-0 focus:border-primary transition-all outline-none shadow-sm"
                                    />
                                </div>

                                {/* Folder Selection Input */}
                                <div className="flex flex-col gap-2">
                                    <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-gray-500">
                                        所属项目 (文件夹)
                                    </label>
                                    <div className="relative">
                                        <select
                                            value={editPaperFormData.folderId}
                                            onChange={(e) => setEditPaperFormData({ ...editPaperFormData, folderId: e.target.value })}
                                            className="w-full bg-white border border-gray-200 rounded-lg px-4 py-3 font-sans text-base text-ink focus:ring-0 focus:border-primary transition-all outline-none shadow-sm appearance-none bg-none cursor-pointer"
                                        >
                                            <option value="">未归档 (My Library)</option>
                                            {folders.map(folder => (
                                                <option key={folder.id} value={folder.id}>
                                                    {folder.title}
                                                </option>
                                            ))}
                                        </select>
                                        <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                                            <Icon name="expand_more" />
                                        </div>
                                    </div>
                                </div>

                                <div className="flex-1"></div>

                                {/* Actions */}
                                <div className="mt-auto flex items-center justify-end gap-3 pt-4">
                                    <button
                                        type="button"
                                        onClick={() => setIsEditPaperModalOpen(false)}
                                        className="px-5 py-2.5 rounded-lg text-gray-500 font-bold font-sans text-sm hover:bg-gray-100 transition-colors"
                                    >
                                        取消
                                    </button>

                                    {/* Delete Button */}
                                    <button
                                        type="button"
                                        onClick={handleDeletePaperFromModal}
                                        className={`px-5 py-2.5 rounded-lg font-bold font-sans text-sm transition-colors ${isPaperDeleteConfirming
                                            ? 'bg-red-600 text-white hover:bg-red-700 shadow-sm'
                                            : 'text-red-600 hover:bg-red-50'
                                            }`}
                                    >
                                        {isPaperDeleteConfirming ? '确认删除' : '删除论文'}
                                    </button>

                                    <button
                                        type="submit"
                                        className="px-6 py-2.5 rounded-lg bg-primary text-white font-bold font-sans text-sm shadow-tactile hover:bg-primary-dark transition-all active:translate-y-[1px]"
                                    >
                                        保存更改
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            )}

            {/* Rest of the modals */}
            {/* ... */}

            {/* --- NEW/EDIT PROJECT (FOLDER) MODAL --- */}
            {isProjectModalOpen && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
                    {/* Backdrop */}
                    <div
                        className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity"
                        onClick={() => setIsProjectModalOpen(false)}
                    ></div>

                    {/* Modal Content */}
                    <div className="bg-[#fdfbf7] w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col md:flex-row relative z-10 border border-[#e5e0db] animate-fade-in-up">

                        {/* Left Column: Preview */}
                        <div className="w-full md:w-5/12 bg-[#f2ede9] p-8 flex flex-col items-center justify-center border-r border-[#e5e0db] relative">
                            <div className="absolute inset-0 bg-paper-noise opacity-20 pointer-events-none"></div>
                            <span className="text-[10px] font-bold font-sans uppercase tracking-widest text-gray-400 mb-6 relative z-10">实时预览</span>

                            {/* Folder Component Preview */}
                            <div
                                className="relative w-full aspect-[3/2] rounded-r-2xl rounded-l-sm shadow-[10px_10px_30px_rgba(0,0,0,0.15)] overflow-hidden flex flex-col justify-between"
                                style={{
                                    background: `linear-gradient(to bottom right, ${projectFormData.color.hex}, ${projectFormData.color.gradientTo})`,
                                    borderLeftWidth: '12px',
                                    borderLeftColor: projectFormData.color.border
                                }}
                            >
                                <div className="absolute inset-0 bg-paper-noise opacity-20 pointer-events-none"></div>
                                <div className="p-5 relative z-10 h-full flex flex-col">
                                    <div className="w-full bg-[#f0e6dd] p-4 shadow-lg rounded-sm border border-black/5 transform rotate-1 transition-transform duration-500">
                                        <h3 className="font-display font-bold text-xl leading-tight text-[#171412] line-clamp-2">
                                            {projectFormData.title || '未命名项目'}
                                        </h3>
                                        <div className="text-xs text-gray-500 mt-2 font-sans uppercase tracking-wider flex items-center justify-between min-h-[1.5em]">
                                            <span>{projectFormData.subtitle}</span>
                                            <Icon name="more_horiz" />
                                        </div>
                                    </div>
                                    <div className="mt-auto pl-1">
                                        <div className="flex items-center gap-2 mb-2 text-white/90">
                                            <Icon name="folder_open" className="text-lg" />
                                            <span className="text-sm font-medium font-sans">
                                                {projectModalMode === 'edit' && editingProjectId
                                                    ? archivePapers.filter(p => p.folderId === editingProjectId).length
                                                    : 0} 项
                                            </span>
                                        </div>
                                        {/* Decorative Bar - Static & Full Width */}
                                        <div className="w-full mt-2 h-1.5 bg-[#d4a76a] rounded-full opacity-80 shadow-sm"></div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Right Column: Edit Form */}
                        <div className="w-full md:w-7/12 p-8 md:p-10 flex flex-col">
                            <div className="flex justify-between items-center mb-6">
                                <h3 className="font-display text-2xl font-bold text-ink">
                                    {projectModalMode === 'create' ? '创建新项目' : '编辑项目'}
                                </h3>
                                <button onClick={() => setIsProjectModalOpen(false)} className="text-gray-400 hover:text-ink transition-colors">
                                    <Icon name="close" className="text-2xl" />
                                </button>
                            </div>

                            <form onSubmit={handleSaveProject} className="flex flex-col gap-6 flex-1">
                                {/* Title Input */}
                                <div className="flex flex-col gap-2">
                                    <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-gray-500">项目标题 <span className="text-accent">*</span></label>
                                    <input
                                        type="text"
                                        value={projectFormData.title}
                                        onChange={(e) => setProjectFormData({ ...projectFormData, title: e.target.value })}
                                        placeholder="例如：神经网络论文"
                                        required
                                        className="w-full bg-white border border-gray-200 rounded-lg px-4 py-3 font-display text-lg text-ink placeholder:text-gray-300 focus:ring-0 focus:border-primary transition-all outline-none shadow-sm"
                                    />
                                </div>

                                {/* Subtitle Input */}
                                <div className="flex flex-col gap-2">
                                    <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-gray-500">副标题 <span className="text-gray-300 font-normal">(可选)</span></label>
                                    <input
                                        type="text"
                                        value={projectFormData.subtitle}
                                        onChange={(e) => setProjectFormData({ ...projectFormData, subtitle: e.target.value })}
                                        placeholder="例如：初稿 V1"
                                        className="w-full bg-white border border-gray-200 rounded-lg px-4 py-3 font-display text-base text-ink placeholder:text-gray-300 focus:ring-0 focus:border-primary transition-all outline-none shadow-sm"
                                    />
                                </div>

                                {/* Color Picker */}
                                <div className="flex flex-col gap-3">
                                    <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-gray-500">封面色系</label>
                                    <div className="grid grid-cols-5 gap-3">
                                        {COLOR_OPTIONS.map((color) => (
                                            <button
                                                key={color.hex}
                                                type="button"
                                                onClick={() => setProjectFormData({ ...projectFormData, color })}
                                                className={`w-full aspect-square rounded-full transition-all duration-200 shadow-sm hover:scale-110 flex items-center justify-center relative
                                            ${projectFormData.color.hex === color.hex ? 'ring-2 ring-offset-2 ring-primary scale-105' : 'hover:shadow-md'}
                                        `}
                                                style={{ backgroundColor: color.hex }}
                                                title={color.name}
                                            >
                                                {projectFormData.color.hex === color.hex && (
                                                    <Icon name="check" className="text-white text-lg drop-shadow-md" />
                                                )}
                                            </button>
                                        ))}
                                    </div>
                                    <span className="text-xs text-gray-400 font-sans text-right mt-1">{projectFormData.color.name}</span>
                                </div>

                                {/* Actions */}
                                <div className="mt-auto flex items-center justify-end gap-3 pt-4">
                                    <button
                                        type="button"
                                        onClick={() => setIsProjectModalOpen(false)}
                                        className="px-5 py-2.5 rounded-lg text-gray-500 font-bold font-sans text-sm hover:bg-gray-100 transition-colors"
                                    >
                                        取消
                                    </button>

                                    {/* Delete Button (Only in Edit Mode) */}
                                    {projectModalMode === 'edit' && (
                                        <button
                                            type="button"
                                            onClick={handleDeleteProject}
                                            className={`px-5 py-2.5 rounded-lg font-bold font-sans text-sm transition-colors ${isProjectDeleteConfirming ? 'bg-red-600 text-white hover:bg-red-700 shadow-sm' : 'text-red-600 hover:bg-red-50'}`}
                                        >
                                            {isProjectDeleteConfirming ? '确认删除' : '删除项目'}
                                        </button>
                                    )}

                                    <button
                                        type="submit"
                                        className="px-6 py-2.5 rounded-lg bg-primary text-white font-bold font-sans text-sm shadow-tactile hover:bg-primary-dark transition-all active:translate-y-[1px]"
                                    >
                                        {projectModalMode === 'create' ? '立即创建' : '更新项目'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            )}

            {/* --- NOTIFICATION MODAL --- */}
            {isNotificationOpen && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={() => setIsNotificationOpen(false)}></div>
                    <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden relative z-10 animate-fade-in-up">
                        {/* 头部 */}
                        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
                            {selectedNotification ? (
                                <>
                                    <button onClick={() => setSelectedNotification(null)} className="flex items-center gap-1 text-gray-500 hover:text-ink transition-colors">
                                        <Icon name="arrow_back" className="text-lg" />
                                        <span className="text-sm font-medium">返回</span>
                                    </button>
                                    <button onClick={() => setIsNotificationOpen(false)} className="text-gray-400 hover:text-ink">
                                        <Icon name="close" className="text-xl" />
                                    </button>
                                </>
                            ) : (
                                <>
                                    <h3 className="text-lg font-bold text-ink">通知中心</h3>
                                    <div className="flex items-center gap-2">
                                        {notifications.some(n => !n.is_read) && (
                                            <button
                                                onClick={async () => {
                                                    try {
                                                        await markAllNotificationsRead();
                                                        setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
                                                    } catch (err) {
                                                        console.error('全部已读失败:', err);
                                                    }
                                                }}
                                                className="text-xs text-primary font-bold hover:underline"
                                            >
                                                全部已读
                                            </button>
                                        )}
                                        <button onClick={() => setIsNotificationOpen(false)} className="text-gray-400 hover:text-ink">
                                            <Icon name="close" className="text-xl" />
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>

                        {/* 内容区 */}
                        <div className="p-0 max-h-[450px] overflow-y-auto">
                            {selectedNotification ? (
                                /* --- 通知详情视图 --- */
                                <div className="p-6 animate-fade-in-up">
                                    <div className="flex items-center gap-2 mb-4">
                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider ${selectedNotification.type === 'welcome' ? 'bg-green-100 text-green-700' :
                                            selectedNotification.type === 'update' ? 'bg-blue-100 text-blue-700' :
                                                'bg-gray-100 text-gray-600'
                                            }`}>
                                            {selectedNotification.type === 'welcome' ? '欢迎' :
                                                selectedNotification.type === 'update' ? '更新' : '系统'}
                                        </span>
                                        <span className="text-xs text-gray-400 font-sans">
                                            {new Date(selectedNotification.created_at).toLocaleString('zh-CN', {
                                                year: 'numeric', month: '2-digit', day: '2-digit',
                                                hour: '2-digit', minute: '2-digit'
                                            })}
                                        </span>
                                    </div>
                                    <h4 className="text-base font-bold text-ink mb-4">{selectedNotification.title}</h4>
                                    <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-wrap">{selectedNotification.content}</p>
                                </div>
                            ) : notifications.length === 0 ? (
                                /* --- 空状态 --- */
                                <div className="py-12 px-6 text-center">
                                    <Icon name="notifications_none" className="text-4xl text-gray-300 mb-3" />
                                    <p className="text-sm text-gray-400">暂无通知</p>
                                </div>
                            ) : (
                                /* --- 通知列表视图 --- */
                                notifications.map((item) => (
                                    <div
                                        key={item.id}
                                        className={`p-4 border-b border-gray-50 hover:bg-gray-50 transition-colors flex gap-3 cursor-pointer ${!item.is_read ? 'bg-primary/5' : ''}`}
                                        onClick={async () => {
                                            setSelectedNotification(item);
                                            if (!item.is_read) {
                                                try {
                                                    await markNotificationRead(item.id);
                                                    setNotifications(prev => prev.map(n =>
                                                        n.id === item.id ? { ...n, is_read: true } : n
                                                    ));
                                                } catch (err) {
                                                    console.error('标记已读失败:', err);
                                                }
                                            }
                                        }}
                                    >
                                        <div className="mt-1.5 shrink-0">
                                            <div className={`w-2 h-2 rounded-full ${!item.is_read ? 'bg-accent' : 'bg-gray-300'}`}></div>
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2 mb-1">
                                                <h4 className="text-sm font-bold text-ink truncate">{item.title}</h4>
                                                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${item.type === 'welcome' ? 'bg-green-100 text-green-700' :
                                                    item.type === 'update' ? 'bg-blue-100 text-blue-700' :
                                                        'bg-gray-100 text-gray-500'
                                                    }`}>
                                                    {item.type === 'welcome' ? '欢迎' :
                                                        item.type === 'update' ? '更新' : '系统'}
                                                </span>
                                            </div>
                                            <p className="text-sm text-gray-500 leading-relaxed mb-1.5 line-clamp-2">{item.content}</p>
                                            <span className="text-xs text-gray-400 font-sans">
                                                {(() => {
                                                    const now = new Date();
                                                    const created = new Date(item.created_at);
                                                    const diffMs = now.getTime() - created.getTime();
                                                    const diffMin = Math.floor(diffMs / 60000);
                                                    if (diffMin < 1) return '刚刚';
                                                    if (diffMin < 60) return `${diffMin}分钟前`;
                                                    const diffHour = Math.floor(diffMin / 60);
                                                    if (diffHour < 24) return `${diffHour}小时前`;
                                                    const diffDay = Math.floor(diffHour / 24);
                                                    if (diffDay < 30) return `${diffDay}天前`;
                                                    return created.toLocaleDateString('zh-CN');
                                                })()}
                                            </span>
                                        </div>
                                        <Icon name="chevron_right" className="text-gray-300 text-sm mt-1 shrink-0" />
                                    </div>
                                ))
                            )}
                        </div>

                        {/* 底部 */}
                        {!selectedNotification && notifications.length > 0 && (
                            <div className="p-3 bg-gray-50 text-center border-t border-gray-100">
                                <span className="text-xs text-gray-400">共 {notifications.length} 条通知</span>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* --- MOVE TO MODAL --- */}
            {isMoveModalOpen && (
                <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={() => setIsMoveModalOpen(false)}></div>
                    <div className="bg-[#fdfbf7] w-full max-w-5xl rounded-2xl shadow-2xl p-8 border border-[#e5e0db] relative z-10 animate-fade-in-up flex flex-col max-h-[85vh]">
                        <div className="flex justify-between items-center mb-6 shrink-0">
                            <h3 className="font-display text-2xl font-bold text-ink">移动 {selectedPaperIds.size} 篇论文至...</h3>
                            <button onClick={() => setIsMoveModalOpen(false)} className="text-gray-400 hover:text-ink transition-colors">
                                <Icon name="close" className="text-2xl" />
                            </button>
                        </div>

                        <div className="overflow-y-auto pr-2 pb-2">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                {/* New Folder Option */}
                                <div
                                    onClick={() => { setIsMoveModalOpen(false); handleOpenCreateProjectModal(); }}
                                    className="group relative w-full aspect-[3/2] rounded-r-2xl rounded-l-sm cursor-pointer flex flex-col items-center justify-center hover:-translate-y-2 hover:shadow-xl transition-all duration-300 bg-white/40 backdrop-blur-sm border-y border-r border-[#C19A6B]/20 overflow-hidden"
                                    style={{
                                        borderLeftWidth: '8px',
                                        borderLeftColor: 'rgba(193, 154, 107, 0.15)'
                                    }}
                                >
                                    <div className="absolute inset-0 bg-paper-noise opacity-30 pointer-events-none"></div>
                                    <div className="absolute inset-2 md:inset-3 border-2 border-dashed border-[#C19A6B]/30 rounded-r-xl rounded-l-sm flex items-center justify-center group-hover:border-[#C19A6B] group-hover:bg-[#C19A6B]/5 transition-all">
                                        <div className="flex flex-col items-center gap-2 text-[#C19A6B]/60 group-hover:text-[#C19A6B] transition-colors">
                                            <div className="w-10 h-10 rounded-full bg-[#C19A6B]/10 flex items-center justify-center border border-[#C19A6B]/10 group-hover:border-[#C19A6B]/30 transition-colors">
                                                <Icon name="add" className="text-xl" />
                                            </div>
                                            <span className="text-[10px] font-sans font-bold tracking-widest uppercase">新建项目</span>
                                        </div>
                                    </div>
                                </div>

                                {/* Existing Folders */}
                                {folders.map(folder => (
                                    <div
                                        key={folder.id}
                                        onClick={() => handleMovePapers(folder.id)}
                                        className="group relative w-full aspect-[3/2] rounded-r-2xl rounded-l-sm transform hover:-translate-y-2 hover:shadow-xl transition-all duration-300 cursor-pointer flex flex-col justify-between shadow-[5px_5px_15px_rgba(0,0,0,0.1)] overflow-hidden"
                                        style={{
                                            background: `linear-gradient(to bottom right, ${folder.gradientFrom}, ${folder.gradientTo})`,
                                            borderLeftWidth: '8px',
                                            borderLeftColor: folder.borderColor
                                        }}
                                    >
                                        <div className="absolute inset-0 bg-paper-noise opacity-20 pointer-events-none"></div>
                                        <div className="p-4 relative z-10 h-full flex flex-col">
                                            <div className="w-full bg-[#f0e6dd] p-3 shadow-md rounded-sm border border-black/5 transform rotate-1 group-hover:rotate-0 transition-transform duration-500">
                                                <h3 className="font-display font-bold text-lg leading-tight line-clamp-2" style={{ color: folder.textColor || '#171412' }}>{folder.title}</h3>
                                                <div className="text-[10px] text-gray-500 mt-1.5 font-sans uppercase tracking-wider min-h-[1.5em] truncate">
                                                    {folder.subtitle}
                                                </div>
                                            </div>
                                            <div className="mt-auto pl-1">
                                                <div className="flex items-center gap-1.5 mb-1.5 text-white/90">
                                                    <Icon name="folder_open" className="text-base" />
                                                    <span className="text-xs font-medium font-sans">{archivePapers.filter(p => p.folderId === folder.id).length} 项</span>
                                                </div>
                                                {/* Decorative Bar - Static & Full Width */}
                                                <div className="w-full mt-1.5 h-1 bg-[#d4a76a] rounded-full opacity-80 shadow-sm"></div>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* --- USER PROFILE SETTINGS MODAL (Apple Style) --- */}
            {isProfileOpen && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={() => setIsProfileOpen(false)}></div>
                    <div className="bg-white w-full max-w-4xl h-[600px] rounded-xl shadow-2xl overflow-hidden relative z-10 flex animate-fade-in-up">
                        {/* Sidebar */}
                        <div className="w-64 bg-gray-50 border-r border-gray-200 flex flex-col">
                            <div className="p-6 border-b border-gray-200/50">
                                <div className="flex items-center gap-3 mb-1">
                                    <div className="w-10 h-10 rounded-full bg-gray-200 overflow-hidden shadow-sm">
                                        {userProfile.avatar ? (
                                            <img src={userProfile.avatar} alt="Avatar" className="w-full h-full object-cover" />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center bg-primary/10 text-primary font-bold text-sm">
                                                {userProfile.name.charAt(0).toUpperCase()}
                                            </div>
                                        )}
                                    </div>
                                    <div>
                                        <div className="font-bold text-sm text-ink">{userProfile.name}</div>
                                        <div className="text-xs text-gray-500">{userProfile.email}</div>
                                    </div>
                                </div>
                            </div>
                            <div className="flex-1 p-3 flex flex-col gap-1">
                                {[
                                    { id: 'general', label: '通用设置', icon: 'settings' },
                                    { id: 'account', label: '账号与安全', icon: 'shield' },
                                    { id: 'billing', label: '订阅管理', icon: 'credit_card' },
                                ].map(item => (
                                    <button
                                        key={item.id}
                                        onClick={() => setActiveSettingTab(item.id)}
                                        className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${activeSettingTab === item.id ? 'bg-primary/5 text-primary' : 'text-gray-600 hover:bg-gray-100'}`}
                                    >
                                        <Icon name={item.icon} className="text-[18px]" />
                                        {item.label}
                                    </button>
                                ))}
                            </div>
                            <div className="p-4 border-t border-gray-200">
                                <button onClick={() => navigate('/')} className="flex items-center gap-2 text-sm text-red-600 font-medium hover:bg-red-50 w-full px-3 py-2 rounded-lg transition-colors">
                                    <Icon name="logout" className="text-[18px]" />
                                    退出登录
                                </button>
                            </div>
                        </div>

                        {/* Content Area */}
                        <div className="flex-1 flex flex-col bg-white">
                            <div className="px-8 py-5 border-b border-gray-100 flex justify-between items-center">
                                <h2 className="text-xl font-bold text-ink">
                                    {activeSettingTab === 'general' && '通用设置'}
                                    {activeSettingTab === 'account' && '账号与安全'}
                                    {activeSettingTab === 'billing' && '订阅管理'}
                                </h2>
                                <button onClick={() => setIsProfileOpen(false)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 hover:bg-gray-200 transition-colors">
                                    <Icon name="close" className="text-lg" />
                                </button>
                            </div>
                            <div className="flex-1 overflow-y-auto p-8">
                                {renderSettingsContent()}
                            </div>

                            {/* Common Action Bar for General & Account tabs */}
                            {activeSettingTab !== 'billing' && (
                                <div className="px-8 py-4 border-t border-gray-100 flex justify-end gap-3 bg-gray-50/30">
                                    <button onClick={() => setIsProfileOpen(false)} className="px-4 py-2 rounded-lg text-gray-600 text-sm font-medium hover:bg-gray-100">取消</button>
                                    <button
                                        onClick={handleSaveProfile}
                                        className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-bold shadow-sm hover:bg-primary-dark"
                                    >
                                        保存更改
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Dashboard;