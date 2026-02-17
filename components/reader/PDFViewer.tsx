import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import { Icon } from '../Icon';
import { fetchHighlights, deleteHighlight, createHighlight } from '../../lib/api';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

// 配置 pdf.js worker
pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

// ========== 标注数据结构 ==========
interface Annotation {
    id: string;
    page: number;
    type: 'highlight' | 'underline';
    color: string;
    // 归一化坐标：相对于页面的百分比 (0-1)
    rects: { x: number; y: number; w: number; h: number }[];
    text?: string; // 选中的文本内容
}

interface PDFViewerProps {
    pdfUrl: string;       // PDF 文件 URL
    className?: string;
    onQuote?: (text: string, pageNumber: number) => void;
    onPageChange?: (pageNumber: number) => void; // 页码变化回调（用于滚动同步）
    paperId?: string;
    userId?: string;
    source?: 'original' | 'translated'; // PDF 类型：原文或翻译
    hideToolbar?: boolean; // 隐藏内置工具栏（用于嵌套在其他组件中）
    onNumPagesChange?: (numPages: number) => void; // 页数变化回调
    scale?: number; // 外部控制的缩放比例
    onScaleChange?: (scale: number) => void; // 缩放比例变化回调
}

/**
 * PDF 阅读器组件
 * 支持缩放、滚动、页面导航、文本选中 → 多功能组合栏
 */
const PDFViewer: React.FC<PDFViewerProps> = ({
    pdfUrl,
    className = '',
    onQuote,
    onPageChange,
    paperId,
    userId,
    source = 'original', // 默认为原文
    hideToolbar = false,
    onNumPagesChange,
    scale,
    onScaleChange,
}) => {
    const [numPages, setNumPages] = useState<number>(0);
    const [currentPage, setCurrentPage] = useState<number>(1);
    // Use internal state if scale prop is not provided
    const [internalScale, setInternalScale] = useState<number>(1.0);

    // Determine effective scale
    const effectiveScale = scale !== undefined ? scale : internalScale;

    // Page Indicator Visibility State
    const [showPageIndicator, setShowPageIndicator] = useState(false);
    const indicatorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Show indicator on page change
    useEffect(() => {
        setShowPageIndicator(true);
        if (indicatorTimerRef.current) clearTimeout(indicatorTimerRef.current);
        indicatorTimerRef.current = setTimeout(() => {
            setShowPageIndicator(false);
        }, 2000); // Hide after 2 seconds
        return () => {
            if (indicatorTimerRef.current) clearTimeout(indicatorTimerRef.current);
        };
    }, [currentPage]);

    // Helper to update scale (either via prop callback or internal state)
    const updateScale = (newScale: number) => {
        if (onScaleChange) {
            onScaleChange(newScale);
        } else {
            setInternalScale(newScale);
        }
    };

    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string>('');
    const containerRef = useRef<HTMLDivElement>(null);

    // 标注状态
    const [annotations, setAnnotations] = useState<Annotation[]>([]);

    // 从 API 加载高亮数据
    useEffect(() => {
        if (paperId && userId) {
            fetchHighlights({ paperId, userId, source }).then(({ highlights }) => {
                // 将 API 高亮映射为本地 Annotation 格式
                const mapped = highlights.map(h => {
                    const { id: _, ...posData } = h.position_data || {};
                    return {
                        ...posData,
                        id: h.id,
                        color: h.color,
                        text: h.content,
                        page: posData.page || 0,
                        type: posData.type || 'highlight',
                        rects: posData.rects || []
                    };
                });
                setAnnotations(mapped);
            }).catch(err => console.error('加载高亮失败', err));
        }
    }, [paperId, userId, source]);

    // 组合栏状态
    const [toolbar, setToolbar] = useState<{
        visible: boolean;
        x: number;
        y: number;
        text: string;
        pageNumber: number;
    }>({ visible: false, x: 0, y: 0, text: '', pageNumber: 1 });

    // 复制成功提示
    const [copyToast, setCopyToast] = useState(false);

    // PDF 加载成功回调
    const onDocumentLoadSuccess = ({ numPages }: { numPages: number }) => {
        setNumPages(numPages);
        setLoading(false);
        setError('');
        onNumPagesChange?.(numPages);
    };

    // PDF 加载失败回调
    const onDocumentLoadError = (error: Error) => {
        setLoading(false);
        setError('PDF 加载失败：' + error.message);
        console.error('PDF 加载错误：', error);
    };

    // 缩放控制
    const zoomIn = () => updateScale(Math.min(effectiveScale + 0.2, 3.0));
    const zoomOut = () => updateScale(Math.max(effectiveScale - 0.2, 0.5));
    const resetZoom = () => updateScale(1.0);

    // 页面导航（带滚动）
    const goToPage = (page: number) => {
        if (page >= 1 && page <= numPages) {
            setCurrentPage(page);
            const pageId = `page_${source}_${page}`;
            const pageElement = document.getElementById(pageId);
            if (pageElement) {
                pageElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }
    };

    // 滚动监听：实时更新页码
    useEffect(() => {
        if (loading || numPages === 0) return;

        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        const pageNum = parseInt(entry.target.getAttribute('data-page-number') || '1', 10);
                        setCurrentPage(pageNum);
                        onPageChange?.(pageNum);
                    }
                });
            },
            {
                root: containerRef.current,
                threshold: 0.5, // 页面显示超过 50% 时触发
            }
        );

        // 观察所有页面元素（ID 带 source 前缀）
        for (let i = 1; i <= numPages; i++) {
            const el = document.getElementById(`page_${source}_${i}`);
            if (el) observer.observe(el);
        }

        return () => {
            observer.disconnect();
        };
    }, [numPages, loading, source]);

    // ========== 添加标注 (支持 Toggle) ==========
    const addAnnotation = useCallback((type: 'highlight' | 'underline', color: string) => {
        const selection = window.getSelection();
        if (!selection || selection.isCollapsed) return;

        const range = selection.getRangeAt(0);
        const rects = range.getClientRects();

        // 1. 检查选区中心点是否已有相同类型的标注
        // 我们取选区的中心点进行 hit-test
        const centerX = range.getBoundingClientRect().left + range.getBoundingClientRect().width / 2;
        const centerY = range.getBoundingClientRect().top + range.getBoundingClientRect().height / 2;

        // 找到该点下的元素，定位所属页面
        const elements = document.elementsFromPoint(centerX, centerY);
        const pageContainer = elements.find(el => el.getAttribute('data-page-number'));

        if (pageContainer) {
            const pageNumber = parseInt(pageContainer.getAttribute('data-page-number') || '0', 10);
            const pageRect = pageContainer.getBoundingClientRect();
            const relativeCenter = {
                x: (centerX - pageRect.left) / pageRect.width,
                y: (centerY - pageRect.top) / pageRect.height,
            };

            // 查找是否已存在包含此点的同类型标注
            // 用户要求：重新点击此按钮就解除。
            const existingAnnotationIndex = annotations.findIndex(a =>
                a.page === pageNumber &&
                a.type === type &&
                a.color === color &&
                a.rects.some(r =>
                    relativeCenter.x >= r.x && relativeCenter.x <= r.x + r.w &&
                    relativeCenter.y >= r.y && relativeCenter.y <= r.y + r.h
                )
            );

            if (existingAnnotationIndex !== -1) {
                const annotationToRemove = annotations[existingAnnotationIndex];

                // Toggle Off: 移除该标注
                setAnnotations(prev => prev.filter((_, i) => i !== existingAnnotationIndex));
                selection.removeAllRanges();
                setToolbar(prev => ({ ...prev, visible: false }));

                // 调用 API 删除高亮
                if (paperId && userId && annotationToRemove.id) {
                    deleteHighlight(annotationToRemove.id, userId).catch(err => {
                        console.error('删除高亮失败', err);
                    });
                }
                return; // 结束
            }
        }

        // 2. 如果没有命中现有标注，则添加新标注 (原逻辑)
        const newAnnotations: Annotation[] = [];

        // 遍历所有选区矩形
        for (let i = 0; i < rects.length; i++) {
            const rect = rects[i];

            // 找到所属的页面容器
            const elements = document.elementsFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
            const pageContainer = elements.find(el => el.getAttribute('data-page-number'));

            if (pageContainer) {
                const pageNumber = parseInt(pageContainer.getAttribute('data-page-number') || '0', 10);
                const pageRect = pageContainer.getBoundingClientRect();

                // 计算相对坐标（归一化）
                const relativeRect = {
                    x: (rect.left - pageRect.left) / pageRect.width,
                    y: (rect.top - pageRect.top) / pageRect.height,
                    w: rect.width / pageRect.width,
                    h: rect.height / pageRect.height,
                };

                let existing = newAnnotations.find(a => a.page === pageNumber);
                if (!existing) {
                    existing = {
                        id: Math.random().toString(36).substr(2, 9),
                        page: pageNumber,
                        type,
                        color,
                        rects: [],
                        text: selection.toString(),
                    };
                    newAnnotations.push(existing);
                }
                existing.rects.push(relativeRect);
            }
        }

        if (newAnnotations.length > 0) {
            // Optimistic update
            const tempId = Math.random().toString(36).substr(2, 9);
            const newAnnotation = { ...newAnnotations[0], id: tempId }; // Backend will replace ID

            setAnnotations(prev => [...prev, newAnnotation]);
            selection.removeAllRanges();
            setToolbar(prev => ({ ...prev, visible: false }));

            // 保存到 API
            if (paperId && userId) {
                createHighlight({
                    userId,
                    paperId,
                    content: newAnnotation.text || '',
                    color: newAnnotation.color,
                    positionData: {
                        page: newAnnotation.page,
                        type: newAnnotation.type,
                        rects: newAnnotation.rects
                    },
                    source: source // 使用传入的 source 参数
                }).then(({ highlight }) => {
                    // 更新为真实 ID
                    setAnnotations(prev => prev.map(a => a.id === tempId ? { ...a, id: highlight.id } : a));
                }).catch(err => {
                    console.error('保存高亮失败', err);
                    // 回滚
                    setAnnotations(prev => prev.filter(a => a.id !== tempId));
                });
            }
        }
    }, [annotations, paperId, userId, source]);

    // ========== 从选区中提取页码 ==========
    const getPageNumberFromSelection = useCallback((selection: Selection): number => {
        // 尝试从 anchorNode 和 focusNode 两个节点查找页码
        const nodes = [selection.anchorNode, selection.focusNode];

        for (const node of nodes) {
            if (!node) continue;

            let element: HTMLElement | null = node.nodeType === Node.ELEMENT_NODE
                ? node as HTMLElement
                : node.parentElement;

            // 向上遍历 DOM 树，找到带 data-page-number 的 Page 容器
            while (element && element !== containerRef.current) {
                const pageNum = element.getAttribute('data-page-number');
                if (pageNum) {
                    const pn = parseInt(pageNum, 10);
                    if (!isNaN(pn)) return pn;
                }
                element = element.parentElement;
            }
        }

        return currentPage; // 兜底：使用当前页码
    }, [currentPage]);

    // ========== 计算组合栏位置（防溢出优化） ==========
    const computeToolbarPosition = useCallback((range: Range) => {
        const container = containerRef.current;
        if (!container) return null;

        const rect = range.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();

        // 基础位置：选区中心上方
        let x = rect.left - containerRect.left + container.scrollLeft + rect.width / 2;
        let y = rect.top - containerRect.top + container.scrollTop - 12;

        // 防溢出处理
        const toolbarWidth = 200; // 预估工具栏宽度
        const toolbarHeight = 50; // 预估工具栏高度
        const containerWidth = container.clientWidth; // 使用 clientWidth 而不是 scrollWidth，确保在视口内

        // 左右边界限制
        if (x - toolbarWidth / 2 < 10) x = toolbarWidth / 2 + 10;
        if (x + toolbarWidth / 2 > containerWidth - 10) x = containerWidth - toolbarWidth / 2 - 10;

        // 确保不超出 scrollWidth (防止无法点击)
        if (x + toolbarWidth / 2 > container.scrollWidth - 10) x = container.scrollWidth - toolbarWidth / 2 - 10;


        // 上下边界限制 (如果上方空间不足，显示在下方)
        // 检查相对于视口的 top
        const viewportTop = rect.top;
        if (viewportTop < toolbarHeight + 20) { // 如果距离视口顶部太近
            y = rect.bottom - containerRect.top + container.scrollTop + 12 + toolbarHeight;
        }

        return { x, y };
    }, []);

    // ========== 监听文本选中（使用 mouseup 事件） ==========
    const handleMouseUp = useCallback((e: React.MouseEvent) => {
        // 如果点击的是组合栏本身的按钮，不处理
        const target = e.target as HTMLElement;
        if (target.closest('.pdf-selection-toolbar')) return;

        // 延迟一帧让浏览器完成选区更新
        requestAnimationFrame(() => {
            const selection = window.getSelection();
            if (!selection || selection.isCollapsed || !selection.toString().trim()) {
                // 如果没有选中文字，关闭组合栏
                setToolbar(prev => ({ ...prev, visible: false }));
                return;
            }

            const selectedText = selection.toString().trim();
            if (selectedText.length < 3) return;

            // 获取页码
            const pageNumber = getPageNumberFromSelection(selection);

            // 计算位置（已修复滚动偏移）
            const range = selection.getRangeAt(0);
            const pos = computeToolbarPosition(range);

            if (pos) {
                setToolbar({
                    visible: true,
                    x: pos.x,
                    y: pos.y,
                    text: selectedText,
                    pageNumber,
                });
            }
        });
    }, [getPageNumberFromSelection, computeToolbarPosition]);

    // 监听跳转事件（原文 PDF 用 jumpToPdfPage，翻译 PDF 用 jumpToTranslatedPdfPage）
    // 页面 ID 带 source 前缀，避免左右两个 PDF 实例冲突
    useEffect(() => {
        const handleJump = (e: CustomEvent<{ page: number }>) => {
            const page = e.detail.page;
            if (page >= 1 && page <= numPages) {
                setCurrentPage(page);
                const pageId = `page_${source}_${page}`;
                const pageElement = document.getElementById(pageId);
                if (pageElement) {
                    pageElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            }
        };

        const eventName = source === 'translated' ? 'jumpToTranslatedPdfPage' : 'jumpToPdfPage';
        window.addEventListener(eventName, handleJump as EventListener);
        return () => {
            window.removeEventListener(eventName, handleJump as EventListener);
        };
    }, [numPages, source]);

    // ========== 点击其他区域关闭组合栏 ==========
    useEffect(() => {
        const handleMouseDown = (e: MouseEvent) => {
            const target = e.target as HTMLElement;
            // 如果点击的是组合栏自身或其子元素，不关闭
            if (target.closest('.pdf-selection-toolbar')) return;
            // 如果在 PDF 容器内按下鼠标（可能是开始新的选择），延迟关闭
            if (containerRef.current?.contains(target)) {
                // 延迟关闭，让 mouseup 有机会先处理选区
                setTimeout(() => {
                    const sel = window.getSelection();
                    if (!sel || sel.isCollapsed) {
                        setToolbar(prev => ({ ...prev, visible: false }));
                    }
                }, 200);
                return;
            }
            setToolbar(prev => ({ ...prev, visible: false }));
        };

        document.addEventListener('mousedown', handleMouseDown);
        return () => document.removeEventListener('mousedown', handleMouseDown);
    }, []);

    // ========== 组合栏操作 ==========

    // 复制到剪贴板
    const handleCopy = useCallback(async () => {
        if (toolbar.text) {
            try {
                await navigator.clipboard.writeText(toolbar.text);
                setCopyToast(true);
                setTimeout(() => setCopyToast(false), 1500);
            } catch {
                // 降级方案
                document.execCommand('copy');
            }
            setToolbar(prev => ({ ...prev, visible: false }));
            window.getSelection()?.removeAllRanges();
        }
    }, [toolbar.text]);

    // 引用文本
    const handleQuote = useCallback(() => {
        if (toolbar.text && onQuote) {
            onQuote(toolbar.text, toolbar.pageNumber);
            setToolbar(prev => ({ ...prev, visible: false }));
            window.getSelection()?.removeAllRanges();
        }
    }, [toolbar.text, toolbar.pageNumber, onQuote]);

    // 关闭组合栏
    const handleCloseToolbar = useCallback(() => {
        setToolbar(prev => ({ ...prev, visible: false }));
        window.getSelection()?.removeAllRanges();
    }, []);

    return (
        <div className={`flex flex-col h-full ${className}`}>
            {/* 工具栏 */}
            {!hideToolbar && (
                <div className="flex items-center gap-4 px-6 bg-white border-b border-gray-100 shrink-0 h-[72px]">
                    {/* 缩放控制 - 左侧放置 */}
                    <div className="flex items-center gap-1 bg-gray-50 rounded-lg p-1 border border-gray-200/50">
                        <button
                            onClick={zoomOut}
                            disabled={effectiveScale <= 0.5}
                            className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-white hover:shadow-sm disabled:opacity-30 disabled:hover:shadow-none transition-all text-gray-600"
                            title="缩小"
                        >
                            <Icon name="remove" className="text-[16px]" />
                        </button>
                        <span className="text-xs font-bold text-gray-600 font-sans min-w-[40px] text-center select-none">
                            {Math.round(effectiveScale * 100)}%
                        </span>
                        <button
                            onClick={zoomIn}
                            disabled={effectiveScale >= 3.0}
                            className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-white hover:shadow-sm disabled:opacity-30 disabled:hover:shadow-none transition-all text-gray-600"
                            title="放大"
                        >
                            <Icon name="add" className="text-[16px]" />
                        </button>
                    </div>
                </div>
            )}

            {/* PDF 内容区 Wrapper (relative for floating elements) */}
            <div className="flex-1 relative min-h-0">
                {/* Scrollable Document Container */}
                <div
                    ref={containerRef}
                    className="absolute inset-0 overflow-auto bg-gray-100 p-4"
                    onMouseUp={handleMouseUp}
                >
                    {error ? (
                        <div className="flex flex-col items-center justify-center h-full text-gray-500">
                            <Icon name="error" className="text-4xl text-red-400 mb-2" />
                            <p className="text-sm font-sans">{error}</p>
                        </div>
                    ) : (
                        <Document
                            file={pdfUrl}
                            onLoadSuccess={onDocumentLoadSuccess}
                            onLoadError={onDocumentLoadError}
                            loading={
                                <div className="flex items-center justify-center h-96">
                                    <div className="animate-spin rounded-full h-8 w-8 border-2 border-primary border-t-transparent"></div>
                                </div>
                            }
                            className="flex flex-col items-center gap-4"
                        >
                            {Array.from(new Array(numPages), (_, index) => {
                                const pageNum = index + 1;
                                const pageAnnotations = annotations.filter(a => a.page === pageNum);

                                return (
                                    <div
                                        key={`page_${source}_${pageNum}`}
                                        id={`page_${source}_${pageNum}`}
                                        data-page-number={pageNum}
                                        className="shadow-lg relative group" // 添加 relative 以定位标注层
                                    >
                                        <Page
                                            pageNumber={pageNum}
                                            scale={effectiveScale}
                                            className="bg-white transition-all duration-300"
                                            renderTextLayer={true}
                                            renderAnnotationLayer={true}
                                        />

                                        {/* 标注渲染层：使用 multiply 混合，黑色文字保持黑色，仅背景被着色 */}
                                        <div className="absolute inset-0 pointer-events-none z-10" style={{ mixBlendMode: 'multiply' }}>
                                            {pageAnnotations.map(annotation => (
                                                annotation.rects.map((rect, idx) => (
                                                    <div
                                                        key={`${annotation.id}-${idx}`}
                                                        style={{
                                                            position: 'absolute',
                                                            left: `${rect.x * 100}%`,
                                                            top: `${rect.y * 100}%`,
                                                            width: `${rect.w * 100}%`,
                                                            height: `${rect.h * 100}%`,
                                                            backgroundColor: annotation.type === 'highlight' ? annotation.color : 'transparent',
                                                            borderBottom: annotation.type === 'underline' ? `2px solid ${annotation.color}` : 'none',
                                                            opacity: 1,
                                                            // 高亮不设 opacity，由柔和的颜色 + multiply 保证文字可读
                                                        }}
                                                    />
                                                ))
                                            ))}
                                        </div>
                                    </div>
                                );
                            })}
                        </Document>
                    )}

                    {/* ========== 文本选中多功能组合栏 (Inside scroll container to move with selection) ========== */}
                    {toolbar.visible && (
                        <div
                            className="pdf-selection-toolbar absolute z-50 animate-fade-in-up"
                            style={{
                                left: `${toolbar.x}px`,
                                top: `${toolbar.y}px`,
                                transform: 'translate(-50%, -100%)',
                            }}
                        >
                            <div className="flex items-center bg-gray-900/95 backdrop-blur-sm rounded-lg shadow-2xl border border-white/10 overflow-hidden">
                                {/* 高亮按钮组：multiply 混合保证原文黑色字体清晰可读 */}
                                <div className="flex items-center gap-1 border-r border-white/10 pr-1 mr-1">
                                    <button
                                        onClick={() => addAnnotation('highlight', '#ffeb3b')}
                                        className="p-2.5 rounded hover:bg-white/15 text-white/90 hover:text-yellow-300 transition-colors"
                                        title="高亮 (黄)"
                                    >
                                        <div className="w-3 h-3 rounded-full bg-[#ffeb3b] border border-white/20 shadow-[0_0_4px_rgba(255,235,59,0.5)]"></div>
                                    </button>
                                    <button
                                        onClick={() => addAnnotation('highlight', '#ff1744')}
                                        className="p-2.5 rounded hover:bg-white/15 text-white/90 hover:text-red-400 transition-colors"
                                        title="高亮 (红)"
                                    >
                                        <div className="w-3 h-3 rounded-full bg-[#ff1744] border border-white/20 shadow-[0_0_4px_rgba(255,23,68,0.5)]"></div>
                                    </button>
                                    <button
                                        onClick={() => addAnnotation('highlight', '#00e5ff')}
                                        className="p-2.5 rounded hover:bg-white/15 text-white/90 hover:text-cyan-400 transition-colors"
                                        title="高亮 (蓝)"
                                    >
                                        <div className="w-3 h-3 rounded-full bg-[#00e5ff] border border-white/20 shadow-[0_0_4px_rgba(0,229,255,0.5)]"></div>
                                    </button>
                                    <button
                                        onClick={() => addAnnotation('underline', '#ff1744')}
                                        className="p-2.5 rounded hover:bg-white/15 text-white/90 hover:text-red-400 transition-colors"
                                        title="下划线"
                                    >
                                        <Icon name="format_underlined" className="text-lg" />
                                    </button>
                                </div>

                                {/* ❝ 引用 */}
                                <button
                                    onClick={handleQuote}
                                    className="flex items-center gap-1.5 px-3 py-2.5 text-white/90 hover:bg-white/15 hover:text-white transition-colors text-xs font-bold font-sans whitespace-nowrap border-r border-white/10 cursor-pointer"
                                    title="引用到笔记"
                                >
                                    <span className="text-sm">❝</span>
                                    <span>引用</span>
                                </button>

                                {/* 📋 复制 */}
                                <button
                                    onClick={handleCopy}
                                    className="flex items-center gap-1.5 px-3 py-2.5 text-white/90 hover:bg-white/15 hover:text-white transition-colors text-xs font-bold font-sans whitespace-nowrap border-r border-white/10 cursor-pointer"
                                    title="复制文字"
                                >
                                    <span className="text-sm">📋</span>
                                    <span>复制</span>
                                </button>

                                {/* ✕ 关闭 */}
                                <button
                                    onClick={handleCloseToolbar}
                                    className="flex items-center px-2.5 py-2.5 text-white/50 hover:bg-white/15 hover:text-white/80 transition-colors cursor-pointer"
                                    title="关闭"
                                >
                                    <Icon name="close" className="text-[16px]" />
                                </button>
                            </div>

                            {/* 底部三角箭头 */}
                            <div className="absolute left-1/2 -translate-x-1/2 top-full w-0 h-0 border-l-[6px] border-r-[6px] border-t-[6px] border-l-transparent border-r-transparent border-t-gray-900/95"></div>
                        </div>
                    )}
                </div>

                {/* ========== Floating Page Indicator (Fixed Top-Left relative to wrapper) ========== */}
                <div
                    className={`absolute top-6 left-6 z-40 bg-gray-900/80 backdrop-blur-sm text-white px-3 py-1.5 rounded-lg shadow-lg text-sm font-bold font-sans transition-opacity duration-300 pointer-events-none ${showPageIndicator ? 'opacity-100' : 'opacity-0'}`}
                >
                    {currentPage} / {numPages}
                </div>
            </div>


            {/* 复制成功提示 */}
            {copyToast && (
                <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-2 px-4 py-2.5 bg-gray-900/90 text-white text-sm rounded-lg shadow-xl animate-fade-in-up font-sans">
                    <Icon name="check_circle" className="text-green-400 text-[18px]" />
                    <span>已复制到剪贴板</span>
                </div>
            )}
        </div>

    );
};

export default PDFViewer;
