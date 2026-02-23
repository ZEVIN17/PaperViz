import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { ReaderSkeleton } from '../components/Skeleton';
import { ReaderMode } from '../types';
import { supabase } from '../lib/supabase';
import { fetchPaper, PaperRecord, fetchProfile, updateProfile, uploadAvatar, fetchNotifications, markNotificationRead, markAllNotificationsRead, Notification } from '../lib/api';
import { cachedFetch } from '../lib/cache';
import {
    StudyAssistantPanel,
    InspirationNotesPanel,
    BilingualPanel,
    VisionPanel
} from '../components/reader/ReaderPanels';
import PDFViewer from '../components/reader/PDFViewer';
import ResizableSplitter from '../components/reader/ResizableSplitter';
import { InspirationNotesPanelRef } from '../components/reader/InspirationNotesPanel';

// Reusing interfaces from Dashboard for consistent modal behavior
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

const Reader: React.FC = () => {
    const navigate = useNavigate();
    const { paperId } = useParams<{ paperId: string }>();
    const [activeMode, setActiveMode] = useState<ReaderMode>(ReaderMode.BILINGUAL);

    // 功能区最小化状态
    const [isRightPanelMinimized, setIsRightPanelMinimized] = useState(false);
    // 功能区全屏状态
    const [isRightPanelFullscreen, setIsRightPanelFullscreen] = useState(false);

    // 论文数据状态
    const [paperData, setPaperData] = useState<PaperRecord | null>(null);
    const [isLoadingPaper, setIsLoadingPaper] = useState(true);
    const [currentUserId, setCurrentUserId] = useState<string | null>(null);

    // 滚动同步状态：左侧 PDF 和右侧翻译 PDF 同步页码
    const [syncedPage, setSyncedPage] = useState<number>(1);
    // 标记当前是哪个面板在主动滚动，避免循环触发
    const activeScrollSource = useRef<'left' | 'right' | null>(null);
    const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // 处理左侧 PDF 页码变化
    const handleLeftPageChange = useCallback((page: number) => {
        if (activeScrollSource.current === null) {
            activeScrollSource.current = 'left';
            setSyncedPage(page);
            // 清除之前的定时器
            if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
            syncTimeoutRef.current = setTimeout(() => {
                activeScrollSource.current = null;
            }, 100);
        }
    }, []);

    // 处理右侧翻译 PDF 页码变化
    const handleRightPageChange = useCallback((page: number) => {
        if (activeScrollSource.current === null) {
            activeScrollSource.current = 'right';
            setSyncedPage(page);
            // 触发左侧 PDF 跳转到对应页面
            window.dispatchEvent(new CustomEvent('jumpToPdfPage', { detail: { page } }));
            // 清除之前的定时器
            if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
            syncTimeoutRef.current = setTimeout(() => {
                activeScrollSource.current = null;
            }, 100);
        }
    }, []);

    // 分离加载资料逻辑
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

    // 分离加载通知列表逻辑
    const loadNotifications = useCallback(async () => {
        try {
            const { notifications: data } = await fetchNotifications();
            setNotifications(data);
        } catch (err) {
            console.error('加载通知列表失败:', err);
        }
    }, []);

    // 获取当前用户及触发加载
    useEffect(() => {
        supabase.auth.getUser().then(({ data: { user } }) => {
            if (user) {
                setCurrentUserId(user.id);
                loadUserProfile();
            }
        });
    }, [loadUserProfile]);

    // 当用户 ID 加载完成后加载通知
    useEffect(() => {
        if (currentUserId) {
            loadNotifications();
        }
    }, [currentUserId, loadNotifications]);

    // 获取 router 状态传递的标题
    const location = useLocation();
    const passedTitle = location.state?.paperTitle as string | undefined;

    // PDF 文件路径：优先使用后端返回的 file_url，否则回退到本地演示文件
    const pdfUrl = paperData?.file_url || '/papers/Attention is all you need.pdf';
    const paperTitle = passedTitle || paperData?.title || paperData?.filename?.replace('.pdf', '') || 'Attention Is All You Need';

    // 加载论文数据
    useEffect(() => {
        if (!paperId) {
            setIsLoadingPaper(false);
            return;
        }

        setIsLoadingPaper(true);
        cachedFetch(
            `paper_${paperId}`,
            () => fetchPaper(paperId),
            10 * 60 * 1000, // 10 分钟缓存
            (freshData) => setPaperData(freshData.paper),
        )
            .then(({ paper }) => {
                setPaperData(paper);
            })
            .catch(err => {
                console.error('加载论文失败:', err);
            })
            .finally(() => {
                setIsLoadingPaper(false);
            });
    }, [paperId]);

    // --- Quote Interactivity ---
    const notesPanelRef = useRef<InspirationNotesPanelRef>(null);

    const handleQuote = useCallback((text: string, pageNumber: number) => {
        // 1. Switch to Notes mode if not already active
        if (activeMode !== ReaderMode.NOTES) {
            setActiveMode(ReaderMode.NOTES);
            setIsRightPanelMinimized(false);
        }

        // 2. Insert quote (with a slight delay to allow panel rendering if switching modes)
        setTimeout(() => {
            if (notesPanelRef.current) {
                notesPanelRef.current.insertQuote(text, pageNumber);
            }
        }, 100);
    }, [activeMode]);

    // --- Listen for quoteToNotes event from BilingualPanel ---
    useEffect(() => {
        const handleQuoteToNotes = (e: CustomEvent<{ text: string; pageNumber: number }>) => {
            const { text, pageNumber } = e.detail;
            handleQuote(text, pageNumber);
        };

        window.addEventListener('quoteToNotes', handleQuoteToNotes as EventListener);
        return () => {
            window.removeEventListener('quoteToNotes', handleQuoteToNotes as EventListener);
        };
    }, [handleQuote]);

    // --- Modal & Profile State (Duplicated from Dashboard for consistent behavior) ---
    const [isNotificationOpen, setIsNotificationOpen] = useState(false);
    const [isProfileOpen, setIsProfileOpen] = useState(false);
    const [activeSettingTab, setActiveSettingTab] = useState('general');
    const [userProfile, setUserProfile] = useState<UserProfile>(DEFAULT_PROFILE);
    const [tempProfile, setTempProfile] = useState<UserProfile>(DEFAULT_PROFILE);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isAvatarUploading, setIsAvatarUploading] = useState(false);

    // --- 通知 State ---
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [selectedNotification, setSelectedNotification] = useState<Notification | null>(null);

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

    // 已使用 useCallback 并在 getUser 时 fetchProfile，故移除原 localStorage 读取逻辑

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
                                                {tempProfile.name ? tempProfile.name.charAt(0).toUpperCase() : <Icon name="person" className="text-4xl" />}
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
                                        <label className="text-xs text-gray-500 font-bold uppercase font-sans">显示名称</label>
                                        <input
                                            type="text"
                                            value={tempProfile.name}
                                            onChange={(e) => setTempProfile({ ...tempProfile, name: e.target.value })}
                                            className="w-full border-gray-300 rounded-lg text-sm focus:ring-primary focus:border-primary px-3 py-2 bg-gray-50 focus:bg-white transition-colors font-sans"
                                        />
                                    </div>
                                    <p className="text-xs text-gray-400 font-sans">仅用于显示，不作为登录凭证。</p>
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
                                        <div className="text-sm font-bold text-ink font-sans">功能更新</div>
                                        <p className="text-xs text-gray-500 mt-0.5 font-sans">第一时间获取新功能上线通知。</p>
                                    </div>
                                </div>
                                <div className="flex items-start gap-3 p-3 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer border border-transparent hover:border-gray-100">
                                    <input type="checkbox" defaultChecked className="mt-1 rounded text-primary focus:ring-primary border-gray-300" />
                                    <div className="flex-1">
                                        <div className="flex items-center gap-2">
                                            <div className="text-sm font-bold text-ink font-sans">研读周报</div>
                                            <span className="text-[10px] font-bold bg-primary/10 text-primary px-1.5 py-0.5 rounded border border-primary/20 uppercase font-sans">Coming Soon</span>
                                        </div>
                                        <p className="text-xs text-gray-500 mt-0.5 font-sans">每周一发送您的阅读进度与洞察汇总。</p>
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
                                <input type="email" value={tempProfile.email} disabled className="w-full border-gray-200 rounded-lg text-sm bg-gray-100 text-gray-500 px-3 py-2 cursor-not-allowed font-sans" />
                                <p className="text-xs text-gray-400 mt-1 font-sans">如需更改绑定邮箱，请联系管理员。</p>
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
                                    <label className="text-xs text-gray-500 font-bold uppercase font-sans">当前密码</label>
                                    <div className="relative">
                                        <input
                                            type={showCurrentPassword ? "text" : "password"}
                                            placeholder="••••••••"
                                            value={passwordForm.currentPassword}
                                            onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
                                            className="w-full border-gray-300 rounded-lg text-sm focus:ring-primary focus:border-primary px-3 py-2 pr-10 font-sans"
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
                                    <label className="text-xs text-gray-500 font-bold uppercase font-sans">新密码</label>
                                    <div className="relative">
                                        <input
                                            type={showNewPassword ? "text" : "password"}
                                            placeholder="设置新密码"
                                            value={passwordForm.newPassword}
                                            onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                                            className="w-full border-gray-300 rounded-lg text-sm focus:ring-primary focus:border-primary px-3 py-2 pr-10 font-sans"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowNewPassword(!showNewPassword)}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-primary transition-colors"
                                        >
                                            <Icon name={showNewPassword ? "visibility_off" : "visibility"} className="text-lg" />
                                        </button>
                                    </div>
                                    <p className="text-xs text-gray-400 font-sans">密码需包含大小写字母和数字，至少6位</p>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <label className="text-xs text-gray-500 font-bold uppercase font-sans">确认新密码</label>
                                    <div className="relative">
                                        <input
                                            type={showConfirmPassword ? "text" : "password"}
                                            placeholder="再次输入新密码"
                                            value={passwordForm.confirmPassword}
                                            onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                                            className="w-full border-gray-300 rounded-lg text-sm focus:ring-primary focus:border-primary px-3 py-2 pr-10 font-sans"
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
                                <button onClick={() => navigate('/reset-password')} className="mt-2 text-sm text-primary font-bold hover:underline self-start font-sans">忘记密码?</button>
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
                                        <span className="bg-primary text-white text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider font-sans">Current</span>
                                        <h3 className="text-xl font-bold text-primary font-display">Scholar Pro (Beta)</h3>
                                    </div>
                                    <div className="text-3xl font-bold text-ink mb-1 font-display">Free</div>
                                    <p className="text-sm text-gray-600 mb-4 font-sans">Limited time offer for early adopters.</p>
                                    <div className="flex flex-col gap-2 mb-6">
                                        <div className="flex items-center gap-2 text-sm text-gray-700 font-sans">
                                            <Icon name="check_circle" className="text-primary text-[16px]" />
                                            <span>Unlimited Projects</span>
                                        </div>
                                        <div className="flex items-center gap-2 text-sm text-gray-700 font-sans">
                                            <Icon name="check_circle" className="text-primary text-[16px]" />
                                            <span>Advanced AI Insights</span>
                                        </div>
                                    </div>
                                    <button className="bg-white text-primary border border-primary/20 px-4 py-2 rounded-lg text-sm font-bold shadow-sm hover:bg-primary/5 transition-colors font-sans">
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
                                        <h4 className="font-bold text-ink font-sans">Researcher Plus</h4>
                                        <Icon name="radio_button_unchecked" className="text-gray-300 group-hover:text-primary transition-colors" />
                                    </div>
                                    <div className="text-2xl font-bold text-ink mb-2 font-display">$9.9<span className="text-sm text-gray-400 font-normal font-sans">/mo</span></div>
                                    <p className="text-xs text-gray-500 leading-relaxed font-sans">For power users needing API access and team collaboration features.</p>
                                </div>
                                {/* Plan B */}
                                <div className="border border-gray-200 rounded-xl p-5 hover:border-primary/50 transition-colors cursor-pointer group bg-white opacity-60">
                                    <div className="flex justify-between items-start mb-2">
                                        <h4 className="font-bold text-ink font-sans">Lab Enterprise</h4>
                                        <span className="bg-gray-100 text-gray-500 text-[10px] px-1.5 py-0.5 rounded font-bold uppercase font-sans">Coming Soon</span>
                                    </div>
                                    <div className="text-2xl font-bold text-ink mb-2 font-display">Contact</div>
                                    <p className="text-xs text-gray-500 leading-relaxed font-sans">Custom solutions for research labs and universities.</p>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            default:
                return null;
        }
    };

    // Render the appropriate panel based on state
    const renderRightPanel = () => {
        const handleMinimize = () => {
            if (isRightPanelFullscreen) {
                // 从全屏 → 恢复分屏
                setIsRightPanelFullscreen(false);
                setIsRightPanelMinimized(false);
            } else {
                // 从分屏 → 最小化
                setIsRightPanelMinimized(true);
            }
        };
        const handleFullscreen = () => {
            setIsRightPanelFullscreen(true);
            setIsRightPanelMinimized(false);
        };

        switch (activeMode) {
            case ReaderMode.ASSISTANT: return <StudyAssistantPanel onMinimize={handleMinimize} onFullscreen={handleFullscreen} isFullscreen={isRightPanelFullscreen} userId={currentUserId || undefined} />;
            case ReaderMode.NOTES: return (
                <InspirationNotesPanel
                    ref={notesPanelRef}
                    onMinimize={handleMinimize}
                    onFullscreen={handleFullscreen}
                    isFullscreen={isRightPanelFullscreen}
                    paperId={paperId}
                    userId={currentUserId || undefined}
                />
            );
            case ReaderMode.BILINGUAL: return (
                <BilingualPanel
                    onMinimize={handleMinimize}
                    onFullscreen={handleFullscreen}
                    isFullscreen={isRightPanelFullscreen}
                    syncedPage={syncedPage}
                    onPageChange={handleRightPageChange}
                    userId={currentUserId || undefined}
                />
            );
            case ReaderMode.VISION: return <VisionPanel onMinimize={handleMinimize} onFullscreen={handleFullscreen} isFullscreen={isRightPanelFullscreen} />;
            default: return <StudyAssistantPanel onMinimize={handleMinimize} onFullscreen={handleFullscreen} isFullscreen={isRightPanelFullscreen} userId={currentUserId || undefined} />;
        }
    };

    // Shared button class for uniformity
    const sidebarBtnClass = (isActive: boolean) => `
    group relative w-11 h-11 flex items-center justify-center rounded-[16px] transition-all duration-300 outline-none
    ${isActive ? 'bg-primary shadow-[0_8px_16px_rgba(160,82,45,0.25)]' : 'hover:bg-white hover:shadow-md'}
  `;

    const sidebarIconClass = (isActive: boolean) => `
    text-[22px] lg:text-[26px] transition-colors
    ${isActive ? 'text-white' : 'text-gray-400 group-hover:text-primary'}
  `;

    return (
        <div className="h-screen flex flex-col overflow-hidden bg-background-light">
            {/* Top Navigation Bar */}
            <header className="flex items-center justify-between whitespace-nowrap border-b border-solid border-[#e6e2df] px-6 py-3 bg-white z-20 shadow-sm relative h-16 shrink-0">
                <div className="flex items-center gap-4 text-ink">
                    <Logo size="sm" />
                    <div className="hidden md:flex items-center gap-2 ml-4 pl-4 border-l border-gray-200">
                        <span className="text-sm text-gray-500 font-medium font-sans cursor-pointer hover:text-primary" onClick={() => navigate('/dashboard')}>工作台</span>
                        <Icon name="chevron_right" className="text-[14px] text-gray-400" />
                        <span className="text-sm text-primary font-bold truncate max-w-[300px] font-display">{paperTitle}</span>
                    </div>
                </div>

                <div className="flex items-center gap-4">
                    <button
                        onClick={() => setIsNotificationOpen(true)}
                        className="w-9 h-9 rounded-full bg-white shadow-sm border border-gray-200 flex items-center justify-center text-gray-600 hover:text-primary transition-colors"
                    >
                        <div className="relative">
                            <Icon name="notifications" className="text-[20px]" />
                            {notifications.some(n => !n.is_read) && (
                                <div className="absolute top-0 right-0 w-2 h-2 bg-accent rounded-full border border-white"></div>
                            )}
                        </div>
                    </button>
                    <div
                        onClick={handleOpenProfile}
                        className="w-9 h-9 rounded-full bg-gray-200 border border-gray-200 overflow-hidden cursor-pointer hover:scale-105 transition-transform"
                    >
                        {userProfile.avatar ? (
                            <img src={userProfile.avatar} className="w-full h-full object-cover" alt="Profile" />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center bg-primary/10 text-primary font-bold text-sm">
                                {userProfile.name ? userProfile.name.charAt(0).toUpperCase() : <Icon name="person" />}
                            </div>
                        )}
                    </div>
                </div>
            </header>

            <main className="flex flex-1 overflow-hidden relative">
                {/* 加载骨架屏 */}
                {(isLoadingPaper && !paperData) ? (
                    <div className="absolute inset-0 z-10 bg-background-light">
                        <ReaderSkeleton />
                    </div>
                ) : (
                    <>
                        {/* 使用可拖拽分割布局；min-w-0 保证在窄屏下右侧按钮栏仍可见 */}
                        <div className="hidden md:flex flex-1 h-full min-w-0">
                            <ResizableSplitter
                                isRightPanelMinimized={isRightPanelMinimized}
                                isRightPanelFullscreen={isRightPanelFullscreen}
                                onMinimizedChange={(minimized) => {
                                    setIsRightPanelMinimized(minimized);
                                    if (!minimized) setIsRightPanelFullscreen(false);
                                }}
                                defaultLeftWidth={50}
                                minLeftWidth={30}
                                maxLeftWidth={70}
                                sidebarWidth={5}
                                leftPanel={
                                    <PDFViewer
                                        pdfUrl={pdfUrl}
                                        className="h-full"
                                        onQuote={handleQuote}
                                        onPageChange={handleLeftPageChange}
                                        paperId={paperId}
                                        userId={currentUserId || undefined}
                                    />
                                }
                                rightPanel={
                                    <div className="h-full min-w-0 overflow-hidden">
                                        {renderRightPanel()}
                                    </div>
                                }
                                rightSidebar={
                                    <div className="flex flex-col h-full justify-center px-3 items-center w-full overflow-hidden">
                                        <div className="flex flex-col gap-5 w-full items-center overflow-hidden">
                                            {/* 1. 全文翻译（翻译为中文） */}
                                            <button
                                                onClick={() => {
                                                    setActiveMode(ReaderMode.BILINGUAL);
                                                    setIsRightPanelMinimized(false);
                                                    setIsRightPanelFullscreen(false);
                                                }}
                                                className={sidebarBtnClass(activeMode === ReaderMode.BILINGUAL)}
                                            >
                                                <Icon name="translate" className={sidebarIconClass(activeMode === ReaderMode.BILINGUAL)} />
                                                <div className="absolute right-full mr-4 bg-ink text-white text-xs px-2.5 py-1.5 rounded-md opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 font-sans shadow-md">全文翻译</div>
                                            </button>

                                            {/* 2. Inspiration Notes (灵感便笺) */}
                                            <button
                                                onClick={() => {
                                                    setActiveMode(ReaderMode.NOTES);
                                                    setIsRightPanelMinimized(false);
                                                    setIsRightPanelFullscreen(false);
                                                }}
                                                className={sidebarBtnClass(activeMode === ReaderMode.NOTES)}
                                            >
                                                <Icon name="edit_note" className={sidebarIconClass(activeMode === ReaderMode.NOTES)} />
                                                <div className="absolute right-full mr-4 bg-ink text-white text-xs px-2.5 py-1.5 rounded-md opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 font-sans shadow-md">灵感便笺</div>
                                            </button>

                                            {/* 3. Study Assistant (研读助手) */}
                                            <button
                                                onClick={() => {
                                                    setActiveMode(ReaderMode.ASSISTANT);
                                                    setIsRightPanelMinimized(false);
                                                    setIsRightPanelFullscreen(false);
                                                }}
                                                className={sidebarBtnClass(activeMode === ReaderMode.ASSISTANT)}
                                            >
                                                <Icon name="psychology" className={sidebarIconClass(activeMode === ReaderMode.ASSISTANT) + (activeMode === ReaderMode.ASSISTANT ? ' filled' : '')} />
                                                <div className="absolute right-full mr-4 bg-ink text-white text-xs px-2.5 py-1.5 rounded-md opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 font-sans shadow-md">研读助手</div>
                                            </button>

                                            {/* 4. Vision (论文视界) */}
                                            <button
                                                onClick={() => {
                                                    setActiveMode(ReaderMode.VISION);
                                                    setIsRightPanelMinimized(false);
                                                    setIsRightPanelFullscreen(false);
                                                }}
                                                className={sidebarBtnClass(activeMode === ReaderMode.VISION)}
                                            >
                                                <Icon name="visibility" className={sidebarIconClass(activeMode === ReaderMode.VISION) + (activeMode === ReaderMode.VISION ? ' filled' : '')} />
                                                <div className="absolute right-full mr-4 bg-ink text-white text-xs px-2.5 py-1.5 rounded-md opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 font-sans shadow-md">论文视界</div>
                                            </button>
                                        </div>
                                    </div>
                                }
                            />
                        </div>

                        {/* Mobile Warning */}
                        <div className="md:hidden absolute inset-0 bg-background-light z-50 flex flex-col items-center justify-center p-8 text-center">
                            <Icon name="desktop_windows" className="text-primary text-6xl mb-4" />
                            <h2 className="text-2xl font-bold mb-2 font-display">Desktop View Required</h2>
                            <p className="text-gray-600 font-sans">The Research Reader interface is optimized for larger screens.</p>
                        </div>
                    </>
                )}
            </main>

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
                                <span className="text-xs text-gray-400 font-sans">仅显示最近30天的通知</span>
                            </div>
                        )}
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
                                                {userProfile.name ? userProfile.name.charAt(0).toUpperCase() : <Icon name="person" />}
                                            </div>
                                        )}
                                    </div>
                                    <div>
                                        <div className="font-bold text-sm text-ink font-sans">{userProfile.name}</div>
                                        <div className="text-xs text-gray-500 font-sans">{userProfile.email}</div>
                                    </div>
                                </div>
                            </div>
                            <div className="flex-1 p-3 flex flex-col gap-1 font-sans">
                                {[
                                    { id: 'general', label: '通用设置', icon: 'settings' },
                                    { id: 'account', label: '账号与安全', icon: 'shield' },
                                    { id: 'billing', label: '订阅管理', icon: 'credit_card' },
                                ].map(item => (
                                    <button
                                        key={item.id}
                                        onClick={() => setActiveSettingTab(item.id)}
                                        className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${activeSettingTab === item.id ? 'bg-white shadow-sm text-primary' : 'text-gray-600 hover:bg-gray-100'}`}
                                    >
                                        <Icon name={item.icon} className="text-[18px]" />
                                        {item.label}
                                    </button>
                                ))}
                            </div>
                            <div className="p-4 border-t border-gray-200 font-sans">
                                <button onClick={() => navigate('/')} className="flex items-center gap-2 text-sm text-red-600 font-medium hover:bg-red-50 w-full px-3 py-2 rounded-lg transition-colors">
                                    <Icon name="logout" className="text-[18px]" />
                                    退出登录
                                </button>
                            </div>
                        </div>

                        {/* Content Area */}
                        <div className="flex-1 flex flex-col bg-white">
                            <div className="px-8 py-5 border-b border-gray-100 flex justify-between items-center">
                                <h2 className="text-xl font-bold text-ink font-display">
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
                                <div className="px-8 py-4 border-t border-gray-100 flex justify-end gap-3 bg-gray-50/30 font-sans">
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

export default Reader;