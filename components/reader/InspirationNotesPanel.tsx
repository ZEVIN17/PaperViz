import React, { useState, useEffect, useRef, useCallback, forwardRef, useImperativeHandle } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Typography from '@tiptap/extension-typography';
import { TextStyle } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
// @ts-ignore
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { Icon } from '../Icon';
import { NoteEditorToolbar } from './NoteEditorToolbar';
import { FontSize } from './extensions/FontSize';
import { PdfQuoteBlock } from './extensions/PdfQuoteBlock';
import { fetchNotes, createNote, updateNote, deleteNote } from '../../lib/api';

export interface InspirationNotesPanelRef {
    insertQuote: (text: string, pageNumber: number) => void;
}

// ==================== 类型定义 ====================

/**
 * 笔记数据结构
 */
interface Note {
    id: string;
    title: string;
    content: string;       // HTML 内容
    date: string;
    excerpt: string;       // 纯文本摘要
}

/**
 * 灵感便签面板组件属性
 */
interface InspirationNotesPanelProps {
    onMinimize?: () => void;
    onFullscreen?: () => void;
    isFullscreen?: boolean;
    paperId?: string;
    userId?: string;
}

// ==================== 主面板组件 ====================

export const InspirationNotesPanel = forwardRef<InspirationNotesPanelRef, InspirationNotesPanelProps>(({
    onMinimize,
    onFullscreen,
    isFullscreen,
    paperId,
    userId
}, ref) => {
    const [view, setView] = useState<'list' | 'editor'>('list');
    const [notes, setNotes] = useState<Note[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [activeNoteId, setActiveNoteId] = useState<string | null>(null);

    // 选择模式状态
    const [isSelectionMode, setIsSelectionMode] = useState(false);
    const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(new Set());
    const [isDeleteConfirming, setIsDeleteConfirming] = useState(false);

    // 保存状态
    const [isSaved, setIsSaved] = useState(true);
    const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // 容器宽度响应式支持
    const [containerWidth, setContainerWidth] = useState<number | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    // 最新 ID Ref 避免 tiptap 回调闭包过时问题
    const activeNoteIdRef = useRef<string | null>(activeNoteId);
    useEffect(() => { activeNoteIdRef.current = activeNoteId; }, [activeNoteId]);

    // Load notes from API
    useEffect(() => {
        if (paperId && userId) {
            setIsLoading(true);
            fetchNotes({ paperId, userId }).then(({ notes: apiNotes }) => {
                const mappedNotes = apiNotes.map(n => {
                    // 从 content 中分离标题（首个 h1）和正文
                    const div = document.createElement('div');
                    div.innerHTML = n.content;
                    const h1Element = div.querySelector('h1');
                    const title = h1Element?.innerText || div.innerText.split('\n')[0].substring(0, 20) || '未命名笔记';

                    // 移除首个 h1，剩余作为编辑器正文内容
                    if (h1Element) {
                        h1Element.remove();
                    }
                    const bodyContent = div.innerHTML;
                    const plainText = div.innerText || '';

                    return {
                        id: n.id,
                        title: title,
                        content: bodyContent,   // 不含标题的正文内容
                        date: new Date(n.created_at).toLocaleDateString(),
                        excerpt: plainText.slice(0, 100) + (plainText.length > 100 ? '...' : '')
                    };
                });
                setNotes(mappedNotes);
            }).catch(err => console.error('Failed to load notes', err))
                .finally(() => setIsLoading(false));
        } else {
            setIsLoading(false);
        }
    }, [paperId, userId]);

    // 监听容器宽度，用于气泡菜单自适应
    useEffect(() => {
        if (!containerRef.current) return;

        const updateWidth = () => {
            if (containerRef.current) {
                setContainerWidth(containerRef.current.clientWidth);
            }
        };

        updateWidth();
        window.addEventListener('resize', updateWidth);

        // 使用 ResizeObserver 监听更精细的变化（如侧边栏拖拽）
        const resizeObserver = new ResizeObserver(updateWidth);
        resizeObserver.observe(containerRef.current);

        return () => {
            window.removeEventListener('resize', updateWidth);
            resizeObserver.disconnect();
        };
    }, []);

    // 组件卸载时清理防抖定时器，防止内存泄漏
    useEffect(() => {
        return () => {
            if (saveTimerRef.current) {
                clearTimeout(saveTimerRef.current);
            }
        };
    }, []);

    const activeNote = notes.find(n => n.id === activeNoteId);

    // ========== Tiptap 编辑器初始化 ==========
    const editor = useEditor({
        extensions: [
            StarterKit.configure({
                heading: { levels: [1, 2, 3] },
            }),
            Placeholder.configure({
                placeholder: '开始记录你的研究笔记...',
            }),
            Typography,
            TextStyle,
            Color,
            Highlight.configure({ multicolor: true }),
            Link.configure({ openOnClick: false }),
            Underline,
            FontSize,
            PdfQuoteBlock,
        ],
        content: activeNote?.content || '',
        editorProps: {
            attributes: {
                // 移除 px-4，让父容器控制内边距以保持对齐
                class: 'tiptap-editor prose prose-sm max-w-none focus:outline-none min-h-[400px] py-6 text-base leading-relaxed',
            },
        },
        onUpdate: ({ editor }) => {
            const html = editor.getHTML();
            handleUpdateNote('content', html);
        },
    });

    // 暴露给父组件的方法
    useImperativeHandle(ref, () => ({
        insertQuote: (text: string, pageNumber: number) => {
            // 1. 如果当前没有活跃笔记，自动创建一个新笔记
            if (!activeNoteId) {
                // Create temp ID, will be replaced by API call result in handleCreateNote logic if we moved it here
                // But handleCreateNote is async with API now. 
                // Let's use handleCreateNote to create, but we need to wait for it.
                // For simplicity, we can just trigger creation and wait for effect or...
                // Actually, let's create a local note first then sync to API.

                const tempId = 'temp_' + Date.now();
                const newNote: Note = {
                    id: tempId,
                    title: `笔记：引用 (P${pageNumber})`,
                    content: '',
                    date: '刚刚',
                    excerpt: text.substring(0, 50) + '...',
                };

                setNotes(prev => [newNote, ...prev]);
                setActiveNoteId(tempId);
                setView('editor');

                // API Call
                if (paperId && userId) {
                    createNote({
                        paperId,
                        userId,
                        content: `<h1>${newNote.title}</h1>`, // Init with title
                        format: 'html'
                    }).then(({ note }) => {
                        setNotes(prev => {
                            const newNotes = prev.map(n => n.id === tempId ? { ...n, id: note.id } : n);
                            // 立即检查这期间是否有新的内容写入，防止保存竞争导致的丢失
                            const currentTarget = newNotes.find(n => n.id === note.id);
                            if (currentTarget && currentTarget.content) {
                                const titleHtml = currentTarget.title ? `<h1>${currentTarget.title}</h1>` : '';
                                updateNote(note.id, titleHtml + currentTarget.content).catch(err => console.error(err));
                            }
                            return newNotes;
                        });
                        setActiveNoteId(note.id);
                    });
                }

                pendingQuoteRef.current = { text, pageNumber };
            } else {
                // 2. 如果已有活跃笔记，直接插入
                if (editor) {
                    editor.chain().focus().setPdfQuoteBlock({ text, pageNumber }).run();
                    // 插入一个换行，方便继续输入
                    editor.chain().focus().enter().run();
                }
            }
        }
    }));

    // 用于处理自动创建笔记后的引用插入
    const pendingQuoteRef = useRef<{ text: string, pageNumber: number } | null>(null);

    useEffect(() => {
        if (editor && pendingQuoteRef.current) {
            const { text, pageNumber } = pendingQuoteRef.current;
            // 稍微延迟一下确保编辑器完全加载
            setTimeout(() => {
                editor.chain().focus().setPdfQuoteBlock({ text, pageNumber }).run();
                editor.chain().focus().enter().run();
                pendingQuoteRef.current = null;
            }, 100);
        }
    }, [editor, activeNoteId]); // 当 editor 重新创建（切换笔记时）触发

    // 切换笔记时更新编辑器内容
    useEffect(() => {
        if (editor && activeNote && view === 'editor') {
            // 只在切换笔记时重置内容，避免输入时重置
            const currentContent = editor.getHTML();
            if (currentContent !== activeNote.content) {
                // Avoid resetting if content is effectively same to prevent cursor jump? 
                // But activeNote.content comes from state which comes from editor onUpdate.
                // So checking likely safe.
                editor.commands.setContent(activeNote.content || '');
            }
        }
    }, [activeNoteId, view]);



    // ========== 笔记操作 ==========
    const handleCreateNote = useCallback(() => {
        const tempId = 'temp_' + Date.now();
        const newNote: Note = {
            id: tempId,
            title: '未命名笔记',
            content: '',
            date: '刚刚',
            excerpt: '',
        };
        setNotes(prev => [newNote, ...prev]);
        setActiveNoteId(tempId);
        setView('editor');

        if (paperId && userId) {
            createNote({
                paperId,
                userId,
                content: '',
                format: 'html'
            }).then(({ note }) => {
                setNotes(prev => {
                    const newNotes = prev.map(n => n.id === tempId ? { ...n, id: note.id } : n);
                    // 兜底保存（万一创建期间用户打了字）
                    const currentTarget = newNotes.find(n => n.id === note.id);
                    if (currentTarget && currentTarget.content) {
                        const titleHtml = currentTarget.title ? `<h1>${currentTarget.title}</h1>` : '';
                        updateNote(note.id, titleHtml + currentTarget.content).catch(err => console.error(err));
                    }
                    return newNotes;
                });
                setActiveNoteId(note.id);
            });
        }
    }, [paperId, userId]);

    const handleOpenNote = useCallback((id: string) => {
        setActiveNoteId(id);
        setView('editor');
    }, []);

    const handleUpdateNote = useCallback((field: 'title' | 'content', value: string) => {
        const currentActiveId = activeNoteIdRef.current;
        if (!currentActiveId) return;

        setNotes(prev => prev.map(n => {
            if (n.id !== currentActiveId) return n;
            const updated = { ...n, [field]: value };
            if (field === 'content') {
                // 更新摘要：提取纯文本前 100 个字符
                const plainText = value.replace(/<[^>]+>/g, '').trim();
                updated.excerpt = plainText.slice(0, 100) + (plainText.length > 100 ? '...' : '');
                // 从 content 中同步标题（提取首个 h1/h2/h3）
                const titleMatch = value.match(/<h[123][^>]*>(.*?)<\/h[123]>/i);
                if (titleMatch) {
                    const extractedTitle = titleMatch[1].replace(/<[^>]+>/g, '').trim();
                    if (extractedTitle) updated.title = extractedTitle;
                }
            }
            return updated;
        }));

        setIsSaved(false);
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

        saveTimerRef.current = setTimeout(() => {
            const finalId = activeNoteIdRef.current;
            // 防止在 tempId 未转正的情况下触发无效的网络存盘要求
            if (finalId && !finalId.startsWith('temp_') && paperId && userId) {
                // 保存时将标题作为 <h1> 前缀拼接到 content，确保标题持久化
                setNotes(currentNotes => {
                    const currentNote = currentNotes.find(n => n.id === finalId);
                    if (currentNote) {
                        // 构建保存用的完整内容：标题 h1 + 编辑器正文
                        const titleHtml = currentNote.title ? `<h1>${currentNote.title}</h1>` : '';
                        const fullContent = titleHtml + currentNote.content;
                        updateNote(finalId, fullContent)
                            .then(() => setIsSaved(true))
                            .catch(() => setIsSaved(false));
                    }
                    return currentNotes;
                });
            } else if (finalId && !finalId.startsWith('temp_')) {
                setIsSaved(true);
            }
        }, 1000);
    }, [paperId, userId]);

    // 导出笔记 (PDF Iframe 隔离方案：解决裁切与样式干扰)
    const handleExport = useCallback(async () => {
        if (!activeNote) return;

        // 1. 创建遮罩层 (UX)
        const overlay = document.createElement('div');
        Object.assign(overlay.style, {
            position: 'fixed',
            top: '0',
            left: '0',
            width: '100vw',
            height: '100vh',
            backgroundColor: 'rgba(0, 0, 0, 0.7)',
            zIndex: '9998',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backdropFilter: 'blur(4px)',
            color: 'white',
            flexDirection: 'column',
            gap: '16px'
        });
        overlay.innerHTML = `
            <div class="spinner" style="width: 30px; height: 30px; border: 3px solid #ffffff; border-top-color: transparent; border-radius: 50%; animation: spin 1s linear infinite;"></div>
            <div style="font-weight:bold; font-family:sans-serif;">正在生成高清 PDF...</div>
            <style>@keyframes spin { to { transform: rotate(360deg); } }</style>
        `;
        document.body.appendChild(overlay);

        // 2. 创建 Iframe (独立的渲染沙箱)
        const iframe = document.createElement('iframe');
        Object.assign(iframe.style, {
            position: 'fixed',
            top: '0',
            left: '0',
            width: '794px', // A4 标准宽度
            height: '0',
            border: 'none',
            zIndex: '-9999',
            opacity: '0',
            pointerEvents: 'none'
        });
        document.body.appendChild(iframe);

        try {
            const doc = iframe.contentDocument || iframe.contentWindow?.document;
            if (!doc) throw new Error("无法创建渲染上下文");

            // 3. 写入内容
            doc.open();
            doc.write(`
                <!DOCTYPE html>
                <html>
                <head>
                    <meta charset="utf-8">
                    <style>
                        body {
                            margin: 0;
                            padding: 0;
                            width: 794px;
                            background-color: #ffffff;
                            font-family: "PingFang SC", "Microsoft YaHei", sans-serif;
                            -webkit-font-smoothing: antialiased;
                        }
                        
                        .pdf-container {
                            padding: 48px 64px;
                            box-sizing: border-box;
                            position: relative;
                            width: 100%;
                            min-height: 1123px;
                            overflow: hidden;
                        }

                        h1 {
                            font-size: 28px;
                            font-weight: 800;
                            margin: 0 0 24px 0;
                            line-height: 1.4;
                            color: #111827;
                            border-bottom: 2px solid #f3f4f6;
                            padding-bottom: 16px;
                        }

                        .meta {
                            color: #6b7280;
                            font-size: 14px;
                            margin-bottom: 40px;
                        }

                        .content { 
                            font-size: 16px; 
                            line-height: 1.8;
                            color: #374151;
                            text-align: justify;
                        }
                        
                        .content p { margin-bottom: 1.5em; }
                        .content h1 { font-size: 24px; margin-top: 1.5em; border: none; padding: 0; }
                        .content h2 { font-size: 20px; font-weight: 700; margin-top: 1.4em; margin-bottom: 0.6em; color: #1f2937; }
                        .content h3 { font-size: 18px; font-weight: 600; margin-top: 1.2em; margin-bottom: 0.5em; }
                        
                        .content ul, .content ol { padding-left: 20px; margin-bottom: 1.5em; }
                        .content li { margin-bottom: 0.5em; }
                        
                        .content blockquote {
                            border-left: 4px solid #e5e7eb;
                            background: #f9fafb;
                            margin: 1.5em 0;
                            padding: 16px 20px;
                            color: #4b5563;
                            font-style: italic;
                            border-radius: 4px;
                        }
                        
                        .content img { max-width: 100%; height: auto; border-radius: 6px; display: block; margin: 1.5em auto; }
                        
                        mark { 
                            background-color: #fef08a; 
                            color: #854d0e;
                            padding: 2px 4px; 
                            border-radius: 2px;
                            font-weight: 500;
                        }

                        .watermark-container {
                            position: absolute;
                            top: 0;
                            left: 0;
                            width: 100%;
                            height: 100%;
                            pointer-events: none;
                            z-index: 0;
                            overflow: hidden;
                            display: flex;
                            align-items: center;
                            justify-content: center;
                        }
                        
                        .watermark {
                            transform: rotate(-45deg);
                            font-size: 80px;
                            font-weight: 900;
                            color: #f3f4f6;
                            white-space: nowrap;
                            font-family: sans-serif;
                            opacity: 0.6;
                        }

                        .content-wrapper { position: relative; z-index: 2; }

                        .footer {
                            margin-top: 60px;
                            padding-top: 24px;
                            border-top: 1px solid #f3f4f6;
                            text-align: center;
                            font-size: 12px;
                            color: #9ca3af;
                        }

                        /* 引用块导出样式 */
                        .pdf-quote-block-export {
                            margin: 24px 0;
                            padding: 16px;
                            padding-left: 20px;
                            background-color: #fdfbf7;
                            border-left: 4px solid #a0522d;
                            border-radius: 0 8px 8px 0;
                            position: relative;
                        }
                        .pdf-quote-block-export .quote-content blockquote {
                            margin: 0;
                            color: #374151;
                            font-family: serif;
                            font-style: italic;
                            font-size: 16px;
                            line-height: 1.6;
                        }
                        .pdf-quote-block-export .quote-icon {
                            display: none; /* 导出时不仅显示图标，或可使用纯字符 */
                        }
                        .pdf-quote-block-export .quote-meta {
                            margin-top: 12px;
                            text-align: right;
                            font-size: 12px;
                            color: #a0522d;
                            font-weight: bold;
                        }
                        .pdf-quote-block-export .page-label {
                            background-color: rgba(160, 82, 45, 0.1);
                            padding: 4px 8px;
                            border-radius: 4px;
                        }
                    </style>
                </head>
                <body>
                    <div class="pdf-container">
                        <div class="watermark-container">
                            <div class="watermark">Paperviz</div>
                        </div>
                        <div class="content-wrapper">
                            <h1>${activeNote.title}</h1>
                            <div class="meta">Created: ${activeNote.date}</div>
                            <div class="content">
                                ${activeNote.content}
                            </div>
                            <div class="footer">
                                Created with Paperviz · Research Assistant
                            </div>
                        </div>
                    </div>
                </body>
                </html>
            `);
            doc.close();

            await new Promise(resolve => {
                iframe.onload = resolve;
                setTimeout(resolve, 800);
            });

            const bodyHeight = doc.body.scrollHeight;
            iframe.style.height = bodyHeight + 'px';

            await new Promise(resolve => setTimeout(resolve, 200));

            const { toJpeg } = await import('html-to-image');
            const dataUrl = await toJpeg(doc.body, {
                quality: 0.85,
                backgroundColor: '#ffffff',
                pixelRatio: 2,
                width: 794,
                height: bodyHeight
            });

            const pdfWidth = 210;
            const pdfHeight = (bodyHeight * pdfWidth) / 794;

            const pdf = new jsPDF({
                orientation: 'p',
                unit: 'mm',
                format: [pdfWidth, pdfHeight]
            });

            pdf.addImage(dataUrl, 'JPEG', 0, 0, pdfWidth, pdfHeight);
            pdf.save(`${activeNote.title}.pdf`);

        } catch (err) {
            console.error('PDF Export Error:', err);
            alert('导出遇到问题: ' + err);
        } finally {
            if (document.body.contains(iframe)) document.body.removeChild(iframe);
            if (document.body.contains(overlay)) document.body.removeChild(overlay);
        }

    }, [activeNote]);

    // ========== 选择模式操作 ==========
    const toggleNoteSelection = useCallback((e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        setSelectedNoteIds(prev => {
            const newSet = new Set(prev);
            if (newSet.has(id)) newSet.delete(id);
            else newSet.add(id);
            return newSet;
        });
    }, []);

    const handleDeleteSelected = useCallback(() => {
        if (!isDeleteConfirming) {
            setIsDeleteConfirming(true);
            return;
        }

        // Optimistic delete
        setNotes(prev => prev.filter(n => !selectedNoteIds.has(n.id)));
        setIsSelectionMode(false);
        setIsDeleteConfirming(false);

        // API delete
        if (paperId && userId) {
            selectedNoteIds.forEach(id => {
                deleteNote(id).catch(err => console.error('Failed to delete note', id, err));
            });
        }
        setSelectedNoteIds(new Set());

    }, [isDeleteConfirming, selectedNoteIds, paperId, userId]);

    // ==================== 列表视图 ====================
    if (view === 'list') {
        return (
            <div className="flex flex-col h-full bg-background-light relative">
                {/* 网格背景 */}
                <div className="absolute inset-0 pointer-events-none opacity-40" style={{ backgroundImage: 'linear-gradient(#e5e7eb 1px, transparent 1px), linear-gradient(90deg, #e5e7eb 1px, transparent 1px)', backgroundSize: '24px 24px' }}></div>

                {/* 顶部栏 */}
                <div className="flex h-[72px] shrink-0 items-center justify-between border-b border-dashed border-[#e6e2df] bg-background-light/95 px-6 py-3 backdrop-blur z-10 sticky top-0">
                    <div>
                        <h2 className="text-2xl font-bold text-ink flex items-center gap-2 font-display">
                            <Icon name="book_2" className="text-primary text-[28px]" />
                            灵感便笺
                        </h2>
                        {/* <p className="text-sm text-gray-500 mt-1 font-sans">管理您的阅读笔记 · 支持 PDF 原文引用</p> */}
                    </div>

                    {isSelectionMode ? (
                        <div className="flex items-center gap-2 animate-fade-in-up">
                            <span className="text-xs font-bold text-gray-500 mr-2 font-sans hidden sm:inline-block">已选 {selectedNoteIds.size} 项</span>
                            <button
                                onClick={handleDeleteSelected}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold shadow-sm transition-colors font-sans ${isDeleteConfirming
                                    ? 'bg-red-500 border-red-500 text-white hover:bg-red-600'
                                    : 'bg-white border-gray-200 text-red-500 hover:bg-red-50 hover:border-red-100'
                                    }`}
                            >
                                <Icon name="delete" className="text-[16px]" />
                                {isDeleteConfirming ? '确认删除' : '删除'}
                            </button>
                            <button
                                onClick={() => {
                                    setIsSelectionMode(false);
                                    setSelectedNoteIds(new Set());
                                    setIsDeleteConfirming(false);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-gray-100 border border-transparent text-gray-500 text-xs font-bold hover:bg-gray-200 transition-colors font-sans"
                            >
                                取消
                            </button>
                        </div>
                    ) : (
                        <div className="flex gap-2">
                            <button
                                onClick={() => setIsSelectionMode(true)}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-ink text-xs font-bold shadow-sm hover:bg-gray-50 transition-colors font-sans"
                            >
                                <Icon name="checklist" className="text-[16px]" /> 管理
                            </button>
                            <button
                                onClick={handleCreateNote}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold shadow-sm hover:bg-primary-dark transition-colors font-sans"
                            >
                                <Icon name="add" className="text-[16px]" /> 新建
                            </button>
                            {onFullscreen && (
                                <button
                                    onClick={onFullscreen}
                                    className="w-8 h-8 rounded-full bg-white border border-gray-200 shadow-sm hover:bg-gray-50 flex items-center justify-center text-gray-500 hover:text-primary transition-colors"
                                    title="全屏显示"
                                >
                                    <Icon name="chevron_left" className="text-[18px]" />
                                </button>
                            )}
                            {onMinimize && (
                                <button
                                    onClick={onMinimize}
                                    className="w-8 h-8 rounded-full bg-white border border-gray-200 shadow-sm hover:bg-gray-50 flex items-center justify-center text-gray-500 hover:text-primary transition-colors"
                                    title="最小化功能区"
                                >
                                    <Icon name="chevron_right" className="text-[18px]" />
                                </button>
                            )}
                        </div>
                    )}
                </div>

                {/* 笔记卡片网格 */}
                <div className="flex-1 px-8 py-8 overflow-y-auto z-10">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* 新建笔记快捷入口 */}
                        {!isSelectionMode && (
                            <div
                                onClick={handleCreateNote}
                                className="aspect-[4/3] border-2 border-dashed border-gray-300 rounded-xl flex flex-col items-center justify-center cursor-pointer hover:bg-white/50 hover:border-primary/50 transition-all group"
                            >
                                <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mb-2 group-hover:bg-primary/10 transition-colors">
                                    <Icon name="edit_note" className="text-gray-400 group-hover:text-primary text-2xl" />
                                </div>
                                <span className="text-xs font-bold text-gray-400 font-sans group-hover:text-primary">记录新想法</span>
                            </div>
                        )}

                        {/* 笔记卡片列表 */}
                        {isLoading ? (
                            Array.from({ length: 4 }).map((_, i) => (
                                <div key={`skel-note-${i}`} className="aspect-[4/3] bg-white rounded-xl shadow-sm border border-gray-100 p-6 flex flex-col relative overflow-hidden"
                                    style={{
                                        animation: 'skeleton-pulse 1.5s ease-in-out infinite',
                                        animationDelay: `${i * 0.1}s`,
                                    }}>
                                    <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-gray-200 to-gray-100"></div>
                                    <div className="flex justify-between items-start mb-6 mt-2">
                                        <div style={{ width: '70%', height: 18, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.06)' }}></div>
                                    </div>
                                    <div className="flex-1">
                                        <div style={{ width: '100%', height: 12, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.04)', marginBottom: 8 }}></div>
                                        <div style={{ width: '90%', height: 12, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.04)', marginBottom: 8 }}></div>
                                        <div style={{ width: '60%', height: 12, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.04)' }}></div>
                                    </div>
                                    <div className="pt-4 border-t border-gray-50 mt-auto flex justify-between">
                                        <div style={{ width: '30%', height: 10, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.04)' }}></div>
                                        <div style={{ width: 24, height: 24, borderRadius: '50%', backgroundColor: 'rgba(0,0,0,0.04)' }}></div>
                                    </div>
                                </div>
                            ))
                        ) : (
                            notes.map(note => (
                                <div
                                    key={note.id}
                                    onClick={(e) => isSelectionMode ? toggleNoteSelection(e, note.id) : handleOpenNote(note.id)}
                                    className={`aspect-[4/3] bg-white rounded-xl shadow-sm transition-all border p-6 flex flex-col relative overflow-hidden group
                                    ${isSelectionMode ? 'cursor-pointer' : 'cursor-pointer hover:shadow-md'}
                                    ${isSelectionMode && selectedNoteIds.has(note.id)
                                            ? 'border-primary ring-2 ring-primary/20 ring-offset-1 bg-primary/5'
                                            : 'border-gray-200'
                                        }
                                `}
                                >
                                    {/* 选择复选框 */}
                                    {isSelectionMode && (
                                        <div className="absolute top-3 right-3 z-30">
                                            <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${selectedNoteIds.has(note.id) ? 'bg-primary border-primary' : 'bg-white border-gray-300'}`}>
                                                {selectedNoteIds.has(note.id) && <Icon name="check" className="text-white text-sm font-bold" />}
                                            </div>
                                        </div>
                                    )}

                                    {/* 顶部装饰线 */}
                                    <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary/40 to-primary/10"></div>

                                    <div className="flex justify-between items-start mb-3">
                                        <h3 className="font-display font-bold text-lg text-ink leading-snug line-clamp-2">{note.title}</h3>
                                    </div>

                                    <p className="text-sm text-gray-500 font-wenkai line-clamp-3 leading-relaxed mb-4 flex-1">
                                        {note.excerpt}
                                    </p>

                                    {/* 底部信息栏 */}
                                    <div className="flex items-center justify-between pt-4 border-t border-gray-50 mt-auto">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs text-gray-400 font-sans">{note.date}</span>
                                        </div>
                                        {!isSelectionMode && (
                                            <div className="w-6 h-6 rounded-full bg-gray-50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                                <Icon name="arrow_forward" className="text-[14px] text-gray-400" />
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>
        );
    }

    // ==================== 编辑器视图 ====================
    return (
        <div className="flex flex-col h-full bg-background-light relative animate-fade-in-up">
            {/* 网格背景 */}
            <div className="absolute inset-0 pointer-events-none opacity-40"
                style={{ backgroundImage: 'linear-gradient(#e5e7eb 1px, transparent 1px), linear-gradient(90deg, #e5e7eb 1px, transparent 1px)', backgroundSize: '24px 24px' }}>
            </div>

            {/* 顶部栏 */}
            <div className="flex h-[72px] shrink-0 items-center justify-between border-b border-dashed border-[#e6e2df] bg-background-light/95 px-6 py-3 backdrop-blur z-10 sticky top-0">
                <div className="flex items-center gap-4">
                    <button
                        onClick={() => setView('list')}
                        className="w-10 h-10 rounded-full hover:bg-gray-200/50 flex items-center justify-center transition-colors"
                    >
                        <Icon name="arrow_back" className="text-gray-600 text-[20px]" />
                    </button>
                    <div>
                        <h2 className="text-2xl font-bold text-ink font-display line-clamp-1 max-w-[200px]">
                            {activeNote?.title || '未命名'}
                        </h2>
                        {/* <p className="text-xs text-gray-500 mt-0.5 font-sans">编辑模式</p> */}
                    </div>
                </div>
                <div className="flex gap-2 text-gray-500">
                    <button
                        onClick={handleExport}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#a0522d]/30 text-xs font-bold shadow-sm hover:bg-[#a0522d] hover:text-white transition-all font-sans text-[#a0522d]"
                    >
                        <Icon name="download" className="text-[16px]" /> 导出 PDF
                    </button>
                    {onFullscreen && (
                        <button
                            onClick={onFullscreen}
                            title="全屏显示"
                            className="w-8 h-8 rounded-full bg-white border border-gray-200 shadow-sm hover:bg-gray-50 flex items-center justify-center text-gray-500 hover:text-primary transition-colors"
                        >
                            <Icon name="chevron_left" className="text-[18px]" />
                        </button>
                    )}
                    {onMinimize && (
                        <button
                            onClick={onMinimize}
                            title="最小化功能区"
                            className="w-8 h-8 rounded-full bg-white border border-gray-200 shadow-sm hover:bg-gray-50 flex items-center justify-center text-gray-500 hover:text-primary transition-colors"
                        >
                            <Icon name="chevron_right" className="text-[18px]" />
                        </button>
                    )}
                </div>
            </div>

            {/* Tiptap 工具栏 (已停用) */}


            {/* 编辑器主体 */}
            <div className="flex-1 overflow-y-auto z-10" ref={containerRef}>
                <div className="max-w-2xl mx-auto px-4 pt-6 pb-24">
                    {/* 标题输入 */}
                    <input
                        type="text"
                        value={activeNote?.title || ''}
                        onChange={(e) => handleUpdateNote('title', e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                editor?.commands.focus('start');
                            }
                        }}
                        className="w-full text-3xl font-display font-bold text-ink mb-4 leading-tight outline-none bg-transparent border-none focus:ring-0 p-0 placeholder-gray-300"
                        placeholder="在此输入标题"
                    />

                    {/* Tiptap 气泡菜单 (选中文字时弹出) */}
                    {editor && (
                        <BubbleMenu
                            editor={editor}
                            className="z-[9999] bg-transparent pb-2"
                            // @ts-ignore
                            tippyOptions={{
                                maxWidth: 'none',
                                placement: 'top',
                                offset: [0, 5],
                                popperOptions: { strategy: 'fixed' }
                            }}
                        >
                            <NoteEditorToolbar editor={editor} maxWidth={containerWidth ? containerWidth - 32 : undefined} />
                        </BubbleMenu>
                    )}

                    {/* Tiptap 编辑器内容区 */}
                    <EditorContent editor={editor} />
                </div>
            </div>

            {/* 保存状态指示器 */}
            <div
                className={`absolute bottom-6 right-6 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/90 backdrop-blur-sm border shadow-md text-xs font-medium transition-all duration-300 font-sans ${isSaved
                    ? 'border-green-500/20 text-green-600'
                    : 'border-primary/20 text-primary'
                    }`}
            >
                {isSaved ? (
                    <>
                        <Icon name="check_circle" className="text-[14px]" />
                        <span>已保存</span>
                    </>
                ) : (
                    <>
                        <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
                        <span>保存中...</span>
                    </>
                )}
            </div>
        </div>
    );
});
