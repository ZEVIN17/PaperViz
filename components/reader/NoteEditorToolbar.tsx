import React, { useState, useCallback, useEffect, useReducer } from 'react';
import { Editor } from '@tiptap/react';
import { Icon } from '../Icon';
import './extensions/FontSize'; // Import merely for side effects (types) if possible, or just to ensure it's loaded.
// Since it's a type augmentation, we might need to rely on the d.ts or the file being included in compilation.
// If direct import doesn't work for types, I will use 'any' cast as a fallback.

// ==================== 类型定义 ====================

interface NoteEditorToolbarProps {
    editor: Editor;
    maxWidth?: number | string;
}

// ==================== 颜色配置 ====================

/** 笔的颜色 — 字体颜色 */
const PEN_COLORS = [
    { color: '#1a1a1a', name: '黑色' },
    { color: '#e74c3c', name: '红色' },
    { color: '#3b82f6', name: '蓝色' },
    { color: '#22c55e', name: '绿色' },
];

/** 荧光笔 — 背景高亮 */
const HIGHLIGHT_COLORS = [
    { color: '#FFF3BF', name: '黄色' },
    { color: '#D3F9D8', name: '绿色' },
    { color: '#E5DBFF', name: '紫色' },
    { color: '#FFD8E4', name: '粉色' },
];

// ==================== 主组件 ====================

/**
 * Notability 风格浮动工具栏
 *
 * 极简设计：字体颜色 · 背景高亮 · 划线标注 · 字体大小
 * 居中胶囊形，毛玻璃背景，微动画反馈
 */
export function NoteEditorToolbar({ editor, maxWidth }: NoteEditorToolbarProps) {
    const [activeColor, setActiveColor] = useState('#1a1a1a');
    const [activeHighlight, setActiveHighlight] = useState<string | null>(null);
    const [, forceUpdate] = useReducer(x => x + 1, 0);
    const skipUpdateRef = React.useRef(false);

    // 监听编辑器状态变化，解决按钮视觉滞后问题
    useEffect(() => {
        if (!editor) return;

        const handleUpdate = () => {
            // 如果刚刚是用户手动触发的操作，跳过一次来自编辑器的状态同步
            // 避免编辑器尚未更新完毕时覆盖了我们正确的本地状态
            if (skipUpdateRef.current) {
                skipUpdateRef.current = false;
                return;
            }

            // 同步当前颜色状态（可选，如果需要双向绑定）
            const currentColor = editor.getAttributes('textStyle').color || '#1a1a1a';
            const currentHighlight = editor.getAttributes('highlight').color || null;

            if (currentColor !== activeColor) setActiveColor(currentColor);
            if (currentHighlight !== activeHighlight) setActiveHighlight(currentHighlight);

            forceUpdate();
        };

        editor.on('selectionUpdate', handleUpdate);
        editor.on('transaction', handleUpdate);

        return () => {
            editor.off('selectionUpdate', handleUpdate);
            editor.off('transaction', handleUpdate);
        };
    }, [editor, activeColor, activeHighlight]);

    // ========== 字体颜色 ==========
    const handleSetColor = useCallback((color: string) => {
        skipUpdateRef.current = true; // 标记本次为手动更新
        editor.chain().focus().setColor(color).run();
        setActiveColor(color);
        forceUpdate();
    }, [editor]);

    // ========== 背景高亮 ==========
    const handleSetHighlight = useCallback((color: string) => {
        skipUpdateRef.current = true; // 标记本次为手动更新

        // 立即更新本地状态，解决视觉滞后
        if (activeHighlight === color) {
            editor.chain().focus().unsetHighlight().run();
            setActiveHighlight(null);
        } else {
            editor.chain().focus().setHighlight({ color }).run();
            setActiveHighlight(color);
        }
        forceUpdate();
    }, [editor, activeHighlight]);

    // ========== 字号增减 ==========
    const handleIncreaseFontSize = useCallback(() => {
        (editor.chain().focus() as any).increaseFontSize().run();
    }, [editor]);

    const handleDecreaseFontSize = useCallback(() => {
        (editor.chain().focus() as any).decreaseFontSize().run();
    }, [editor]);

    return (
        <div
            style={{ maxWidth }}
            className="inline-flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-2 rounded-2xl
                bg-white/95 backdrop-blur-xl border border-gray-200/60
                shadow-[0_4px_20px_rgba(0,0,0,0.08),0_0_1px_rgba(0,0,0,0.08)]
                justify-center relative z-20 pointer-events-auto
                flex-wrap transition-all duration-200"
        >
            {/* ===== 字体颜色区 ===== */}
            <div className="flex items-center gap-1">
                {PEN_COLORS.map(pen => (
                    <button
                        key={pen.name}
                        onClick={() => handleSetColor(pen.color)}
                        title={`${pen.name}字体`}
                        className={`
                            relative w-8 h-8 rounded-lg flex flex-col items-center justify-center
                            transition-all duration-200 cursor-pointer group
                            ${activeColor === pen.color
                                ? 'bg-[#a0522d] text-white shadow-sm ring-1 ring-[#a0522d]/20'
                                : 'text-gray-500 hover:bg-gray-100'
                            }
                        `}
                    >
                        <Icon name="edit" className={`text-[18px] ${activeColor === pen.color ? 'text-white' : ''}`} filled={activeColor === pen.color} />
                        <div
                            className={`w-4 h-1 rounded-full mt-0.5 transition-colors ${activeColor === pen.color ? 'bg-white/90' : ''}`}
                            style={{ backgroundColor: activeColor === pen.color ? undefined : pen.color }}
                        />
                    </button>
                ))}
            </div>

            {/* 分隔符 */}
            <Divider />

            {/* ===== 背景高亮区 ===== */}
            <div className="flex items-center gap-1">
                {HIGHLIGHT_COLORS.map(hl => (
                    <button
                        key={hl.name}
                        onClick={() => handleSetHighlight(hl.color)}
                        title={`${hl.name}高亮`}
                        className={`
                            relative w-8 h-8 rounded-lg flex flex-col items-center justify-center
                            transition-all duration-200 cursor-pointer
                            ${activeHighlight === hl.color
                                ? 'bg-[#a0522d] text-white shadow-sm ring-1 ring-[#a0522d]/20'
                                : 'text-gray-500 hover:bg-gray-100'
                            }
                        `}
                    >
                        <Icon name="format_ink_highlighter" className={`text-[18px] ${activeHighlight === hl.color ? 'text-white' : ''}`} filled={activeHighlight === hl.color} />
                        <div
                            className={`w-4 h-1 rounded-full mt-0.5 transition-colors ${activeHighlight === hl.color ? 'bg-white/90' : ''}`}
                            style={{ backgroundColor: activeHighlight === hl.color ? undefined : hl.color }}
                        />
                    </button>
                ))}
            </div>

            {/* 分隔符 */}
            <Divider />

            {/* ===== 划线标注 ===== */}
            <div className="flex items-center gap-0.5">
                {/* 下划线 */}
                <ToolBtn
                    onClick={() => editor.chain().focus().toggleUnderline().run()}
                    isActive={editor.isActive('underline')}
                    title="下划线"
                >
                    <span className="text-[14px] font-bold underline underline-offset-2 leading-none select-none">U</span>
                </ToolBtn>
                {/* 删除线 */}
                <ToolBtn
                    onClick={() => editor.chain().focus().toggleStrike().run()}
                    isActive={editor.isActive('strike')}
                    title="删除线"
                >
                    <span className="text-[14px] font-bold line-through leading-none select-none">S</span>
                </ToolBtn>
                {/* 加粗 */}
                <ToolBtn
                    onClick={() => editor.chain().focus().toggleBold().run()}
                    isActive={editor.isActive('bold')}
                    title="加粗"
                >
                    <span className="text-[14px] font-black leading-none select-none">B</span>
                </ToolBtn>
            </div>

            {/* 分隔符 */}
            <Divider />

            {/* ===== 字体大小 ===== */}
            <div className="flex items-center gap-0.5">
                <ToolBtn
                    onClick={handleDecreaseFontSize}
                    title="减小字号"
                >
                    <span className="text-[12px] font-bold leading-none select-none">A-</span>
                </ToolBtn>
                <ToolBtn
                    onClick={handleIncreaseFontSize}
                    title="增大字号"
                >
                    <span className="text-[16px] font-bold leading-none select-none">A+</span>
                </ToolBtn>
            </div>
        </div>
    );
}

// ==================== 子组件 ====================

/** 分隔线 */
function Divider() {
    return <div className="w-px h-5 bg-gray-200/80 mx-1 shrink-0" />;
}

/** 工具按钮 */
function ToolBtn({
    onClick,
    isActive,
    title,
    children,
}: {
    onClick: () => void;
    isActive?: boolean;
    title: string;
    children: React.ReactNode;
}) {
    return (
        <button
            onClick={onClick}
            title={title}
            className={`
                w-8 h-8 rounded-lg flex items-center justify-center
                transition-all duration-150 cursor-pointer
                ${isActive
                    ? 'bg-[#a0522d] text-white shadow-sm ring-1 ring-[#a0522d]/20'
                    : 'text-gray-600 hover:bg-gray-100 active:scale-95'
                }
            `}
        >
            {children}
        </button>
    );
}
