import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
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
        x: number;       // 选区中心 x（相对容器文档坐标）
        y: number;       // 选区顶部 y（相对容器文档坐标）
        text: string;
        pageNumber: number;
        selectionBottom: number; // 选区底部 y（相对容器文档坐标）
    }>({ visible: false, x: 0, y: 0, text: '', pageNumber: 1, selectionBottom: 0 });
    const toolbarRef = useRef<HTMLDivElement>(null);
    // 工具栏经过边界约束后的最终渲染位置
    const [toolbarPos, setToolbarPos] = useState<{
        left: number;
        top: number;
        arrowLeft: number; // 箭头偏移量（px，相对于工具栏左侧）
        showBelow: boolean; // 是否显示在选区下方
        positioned: boolean; // 是否已完成定位计算
    }>({ left: 0, top: 0, arrowLeft: 0, showBelow: false, positioned: false });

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

    // ========== 计算组合栏位置（返回选区坐标，边界约束在渲染后由 useEffect 处理） ==========
    const computeToolbarPosition = useCallback((range: Range) => {
        const container = containerRef.current;
        if (!container) return null;

        const rect = range.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();

        // 选区中心 x（相对于容器文档坐标）
        const x = rect.left - containerRect.left + container.scrollLeft + rect.width / 2;
        // 选区顶部 y （相对于容器文档坐标）
        const y = rect.top - containerRect.top + container.scrollTop;
        // 选区底部 y
        const selectionBottom = rect.bottom - containerRect.top + container.scrollTop;

        return { x, y, selectionBottom };
    }, []);

    // ========== 工具栏渲染后进行边界约束（基于实际测量尺寸，useLayoutEffect 确保在绘制前完成） ==========
    useLayoutEffect(() => {
        if (!toolbar.visible || !toolbarRef.current || !containerRef.current) {
            if (!toolbar.visible) setToolbarPos(prev => ({ ...prev, positioned: false }));
            return;
        }

        const container = containerRef.current;
        const tbEl = toolbarRef.current;
        const tbWidth = tbEl.offsetWidth;
        const tbHeight = tbEl.offsetHeight;
        const containerWidth = container.clientWidth;
        const scrollLeft = container.scrollLeft;
        const MARGIN = 8; // 距边缘最小间距

        // --- 水平位置：以选区中心为基准，居中对齐，但约束在可视区域内 ---
        let idealLeft = toolbar.x - tbWidth / 2;
        const viewportLeft = scrollLeft + MARGIN;
        const viewportRight = scrollLeft + containerWidth - MARGIN;

        // 约束到可视区域
        if (idealLeft < viewportLeft) idealLeft = viewportLeft;
        if (idealLeft + tbWidth > viewportRight) idealLeft = viewportRight - tbWidth;

        // 箭头位置：指向选区中心点（相对于工具栏左边缘的偏移）
        let arrowLeft = toolbar.x - idealLeft;
        // 约束箭头在工具栏范围内（留 12px 边距避免溢出圆角）
        arrowLeft = Math.max(12, Math.min(arrowLeft, tbWidth - 12));

        // --- 垂直位置：优先显示在上方，直接计算最终 top（不依赖 CSS transform） ---
        const selectionViewportTop = toolbar.y - container.scrollTop;
        let showBelow = false;
        let top: number;

        if (selectionViewportTop < tbHeight + 20) {
            // 上方空间不足，显示在选区下方（留 10px 间隔）
            showBelow = true;
            top = toolbar.selectionBottom + 10;
        } else {
            // 显示在选区上方：top = 选区顶部 - 间隔 - 工具栏高度
            top = toolbar.y - 10 - tbHeight;
        }

        setToolbarPos({ left: idealLeft, top, arrowLeft, showBelow, positioned: true });
    }, [toolbar.visible, toolbar.x, toolbar.y, toolbar.selectionBottom]);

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

            // 计算位置
            const range = selection.getRangeAt(0);
            const pos = computeToolbarPosition(range);
            if (!pos) return;

            setToolbar({
                visible: true,
                x: pos.x,
                y: pos.y,
                selectionBottom: pos.selectionBottom,
                text: selectedText,
                pageNumber,
            });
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

    // 橡皮功能：清除选中段落的所有标注
    const handleClearAnnotations = useCallback(() => {
        const selection = window.getSelection();
        if (!selection || selection.isCollapsed || !selection.toString().trim()) return;

        const range = selection.getRangeAt(0);
        const selectionRects = range.getClientRects();

        if (selectionRects.length === 0) return;

        // 收集选区覆盖的所有区域
        const selectionBounds = {
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity,
        };

        for (let i = 0; i < selectionRects.length; i++) {
            const rect = selectionRects[i];
            selectionBounds.minX = Math.min(selectionBounds.minX, rect.left);
            selectionBounds.minY = Math.min(selectionBounds.minY, rect.top);
            selectionBounds.maxX = Math.max(selectionBounds.maxX, rect.right);
            selectionBounds.maxY = Math.max(selectionBounds.maxY, rect.bottom);
        }

        // 找到当前页面的页码
        const centerX = (selectionBounds.minX + selectionBounds.maxX) / 2;
        const centerY = (selectionBounds.minY + selectionBounds.maxY) / 2;
        const elements = document.elementsFromPoint(centerX, centerY);
        const pageContainer = elements.find(el => el.getAttribute('data-page-number'));

        if (!pageContainer) return;

        const pageNumber = parseInt(pageContainer.getAttribute('data-page-number') || '0', 10);
        const pageRect = pageContainer.getBoundingClientRect();

        // 转换选区边界到页面相对坐标
        const selectionRelBounds = {
            x: (selectionBounds.minX - pageRect.left) / pageRect.width,
            y: (selectionBounds.minY - pageRect.top) / pageRect.height,
            w: (selectionBounds.maxX - selectionBounds.minX) / pageRect.width,
            h: (selectionBounds.maxY - selectionBounds.minY) / pageRect.height,
        };

        // 找出与选区重叠的所有标注（允许一定容差）
        const tolerance = 0.02; // 2% 容差
        const annotationsToRemove = annotations.filter(a => {
            if (a.page !== pageNumber) return false;

            // 检查标注的任意一个矩形是否与选区重叠
            return a.rects.some(r => {
                const overlapX = r.x < selectionRelBounds.x + selectionRelBounds.w + tolerance &&
                    r.x + r.w > selectionRelBounds.x - tolerance;
                const overlapY = r.y < selectionRelBounds.y + selectionRelBounds.h + tolerance &&
                    r.y + r.h > selectionRelBounds.y - tolerance;
                return overlapX && overlapY;
            });
        });

        if (annotationsToRemove.length > 0) {
            // 收集要删除的标注ID
            const idsToDelete = annotationsToRemove.map(a => a.id);

            // 本地状态更新
            setAnnotations(prev => prev.filter(a => !idsToDelete.includes(a.id)));

            // 调用 API 删除高亮
            if (paperId && userId) {
                idsToDelete.forEach(id => {
                    deleteHighlight(id, userId!).catch(err => {
                        console.error('删除高亮失败', err);
                    });
                });
            }
        }

        // 关闭工具栏并清除选区
        selection.removeAllRanges();
        setToolbar(prev => ({ ...prev, visible: false }));
    }, [annotations, paperId, userId]);

    // 关闭组合栏
    const handleCloseToolbar = useCallback(() => {
        setToolbar(prev => ({ ...prev, visible: false }));
        window.getSelection()?.removeAllRanges();
    }, []);

    return (
        <div className={`flex flex-col h-full ${className}`}>
            {/* 工具栏 */}
            {!hideToolbar && (
                <div className="flex items-center gap-4 px-6 bg-[#f5f0e6] border-b border-gray-100 shrink-0 h-[72px]">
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

                    {/* ========== 文本选中多功能组合栏 ========== */}
                    {toolbar.visible && (
                        <div
                            ref={toolbarRef}
                            className="pdf-selection-toolbar absolute z-50"
                            style={{
                                left: `${toolbarPos.left}px`,
                                top: `${toolbarPos.top}px`,
                                // 不使用 translateY(-100%)，top 已经是最终位置
                                paddingBottom: toolbarPos.showBelow ? '0' : '6px',
                                paddingTop: toolbarPos.showBelow ? '6px' : '0',
                                // 定位计算完成前隐藏，避免闪烁
                                opacity: toolbarPos.positioned ? 1 : 0,
                                transition: 'opacity 0.15s ease-in-out',
                            }}
                        >
                            {/* 上方箭头（当工具栏在选区下方时显示） */}
                            {toolbarPos.showBelow && (
                                <div
                                    className="absolute top-0 w-0 h-0 border-l-[5px] border-r-[5px] border-b-[6px] border-l-transparent border-r-transparent drop-shadow-sm"
                                    style={{
                                        borderBottomColor: '#f5f0e6',
                                        left: `${toolbarPos.arrowLeft}px`,
                                        transform: 'translateX(-50%)',
                                    }}
                                />
                            )}

                            <div
                                className="flex items-center gap-0.5 p-1 rounded-xl shadow-lg border border-[#e5ddd0] backdrop-blur-sm"
                                style={{ backgroundColor: '#f5f0e6' }}
                            >
                                {/* 高亮颜色 */}
                                <div className="flex items-center gap-0.5 px-0.5">
                                    <button
                                        onClick={() => addAnnotation('highlight', '#ffeb3b')}
                                        className="w-6 h-6 rounded-md flex items-center justify-center transition-transform hover:scale-110 active:scale-95"
                                        title="高亮 (黄)"
                                    >
                                        <div className="w-4 h-4 rounded-full bg-[#ffeb3b] border border-[#e0c840]/30 shadow-sm"></div>
                                    </button>
                                    <button
                                        onClick={() => addAnnotation('highlight', '#ff1744')}
                                        className="w-6 h-6 rounded-md flex items-center justify-center transition-transform hover:scale-110 active:scale-95"
                                        title="高亮 (红)"
                                    >
                                        <div className="w-4 h-4 rounded-full bg-[#ff1744] border border-[#cc1236]/30 shadow-sm"></div>
                                    </button>
                                    <button
                                        onClick={() => addAnnotation('highlight', '#00e5ff')}
                                        className="w-6 h-6 rounded-md flex items-center justify-center transition-transform hover:scale-110 active:scale-95"
                                        title="高亮 (蓝)"
                                    >
                                        <div className="w-4 h-4 rounded-full bg-[#00e5ff] border border-[#00b8cc]/30 shadow-sm"></div>
                                    </button>
                                </div>

                                {/* 分隔线 */}
                                <div className="w-px h-3 bg-[#a0522d]/20 mx-0.5"></div>

                                {/* 工具按钮：下划线、橡皮、引用（仅原文）、复制 */}
                                <div className="flex items-center gap-0.5">
                                    <button
                                        onClick={() => addAnnotation('underline', '#ff1744')}
                                        className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors text-[#5c4033] hover:bg-[#a0522d] hover:text-white"
                                        title="下划线"
                                    >
                                        <Icon name="format_underlined" className="text-[18px]" />
                                    </button>
                                    {/* 橡皮按钮：清除选中段落的所有标注 */}
                                    <button
                                        onClick={handleClearAnnotations}
                                        className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors text-[#5c4033] hover:bg-[#a0522d] hover:text-white"
                                        title="橡皮擦（清除所有标注）"
                                    >
                                        <Icon name="ink_eraser" className="text-[18px]" />
                                    </button>
                                    {/* 引用按钮：仅在原文PDF显示，翻译PDF不显示 */}
                                    {source !== 'translated' && (
                                        <button
                                            onClick={handleQuote}
                                            className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors text-[#5c4033] hover:bg-[#a0522d] hover:text-white"
                                            title="引用到笔记"
                                        >
                                            <Icon name="format_quote" className="text-[18px]" />
                                        </button>
                                    )}
                                    <button
                                        onClick={handleCopy}
                                        className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors text-[#5c4033] hover:bg-[#a0522d] hover:text-white"
                                        title="复制"
                                    >
                                        <Icon name="content_copy" className="text-[16px]" />
                                    </button>
                                </div>

                                {/* 分隔线 */}
                                <div className="w-px h-3 bg-[#a0522d]/20 mx-0.5"></div>

                                {/* 关闭 */}
                                <button
                                    onClick={handleCloseToolbar}
                                    className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors text-[#5c4033]/60 hover:bg-[#a0522d]/10 hover:text-[#a0522d]"
                                    title="关闭"
                                >
                                    <Icon name="close" className="text-[18px]" />
                                </button>
                            </div>

                            {/* 下方箭头（当工具栏在选区上方时显示） */}
                            {!toolbarPos.showBelow && (
                                <div
                                    className="absolute bottom-0 w-0 h-0 border-l-[5px] border-r-[5px] border-t-[6px] border-l-transparent border-r-transparent drop-shadow-sm"
                                    style={{
                                        borderTopColor: '#f5f0e6',
                                        left: `${toolbarPos.arrowLeft}px`,
                                        transform: 'translateX(-50%)',
                                    }}
                                />
                            )}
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
