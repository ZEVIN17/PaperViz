import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper } from '@tiptap/react';
import React from 'react';
import { Icon } from '../../Icon';

export interface PdfQuoteBlockOptions {
    HTMLAttributes: Record<string, any>;
}

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        pdfQuoteBlock: {
            setPdfQuoteBlock: (attributes: { text: string; pageNumber: number }) => ReturnType;
        };
    }
}

const PdfQuoteBlockComponent = ({ node, deleteNode }: any) => {
    const { text, pageNumber } = node.attrs;

    return (
        <NodeViewWrapper className="pdf-quote-block my-6 group relative" >
            <div className="relative pl-4 border-l-4 border-[#a0522d] bg-[#fdfbf7] p-4 rounded-r-lg shadow-sm hover:shadow-md transition-all" >
                {/* 装饰性引号 */}
                <div className="absolute -top-2 -left-2 bg-white rounded-full p-1 border border-[#a0522d]/20 text-[#a0522d]" >
                    <Icon name="format_quote" className="text-lg" />
                </div>

                {/* 引用内容 */}
                <blockquote className="text-gray-700 font-serif italic leading-relaxed text-base mb-2" >
                    "{text}"
                </blockquote>

                {/* 来源页码 */}
                <div className="flex items-center justify-end gap-2 mt-2" >
                    <div
                        className="flex items-center gap-1.5 px-2 py-1 bg-[#a0522d]/10 rounded text-[#a0522d] text-xs font-bold cursor-pointer hover:bg-[#a0522d]/20 transition-colors"
                        title="点击跳转到 PDF 对应页"
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            // 触发跳转逻辑
                            const event = new CustomEvent('jumpToPdfPage', { detail: { page: pageNumber } });
                            window.dispatchEvent(event);
                        }}
                        onMouseDown={(e) => {
                            // 防止编辑器捕获焦点导致选中
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                    >
                        <Icon name="description" className="text-xs" />
                        <span>Page {pageNumber}</span>
                    </div>
                </div>

                {/* 删除按钮 (悬停显示) */}
                <button
                    onClick={deleteNode}
                    className="absolute top-2 right-2 p-1 text-gray-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="删除引用"
                >
                    <Icon name="close" className="text-sm" />
                </button>
            </div>
        </NodeViewWrapper>
    );
};

export const PdfQuoteBlock = Node.create<PdfQuoteBlockOptions>({
    name: 'pdfQuoteBlock',

    group: 'block',

    atom: true, // 视为原子节点，不可在内部编辑

    addAttributes() {
        return {
            text: {
                default: '',
            },
            pageNumber: {
                default: 1,
            },
        };
    },

    parseHTML() {
        return [
            {
                // 匹配 renderHTML 输出的 div 结构（优先从 data-* 属性提取）
                tag: 'div.pdf-quote-block-export',
                getAttrs: (node: HTMLElement) => {
                    // 优先从 data 属性读取（新格式）
                    const dataText = node.getAttribute('data-text');
                    const dataPage = node.getAttribute('data-page');
                    if (dataText !== null) {
                        return {
                            text: dataText,
                            pageNumber: dataPage ? parseInt(dataPage, 10) : 1,
                        };
                    }
                    // 回退：从 DOM 子节点解析（兼容旧数据）
                    const blockquote = node.querySelector('blockquote');
                    const pageLabel = node.querySelector('.page-label');
                    const text = blockquote?.textContent || '';
                    const pageMatch = pageLabel?.textContent?.match(/\d+/);
                    return {
                        text,
                        pageNumber: pageMatch ? parseInt(pageMatch[0], 10) : 1,
                    };
                },
            },
            {
                // 向后兼容旧的自定义标签格式
                tag: 'pdf-quote-block',
            },
        ];
    },

    renderHTML({ HTMLAttributes, node }) {
        // 输出用于导出和持久化的静态 HTML 结构
        // 通过 data-text / data-page 确保重新加载时可靠解析
        return [
            'div',
            mergeAttributes(HTMLAttributes, {
                class: 'pdf-quote-block-export',
                'data-text': node.attrs.text,
                'data-page': String(node.attrs.pageNumber),
            }),
            [
                'div',
                { class: 'quote-content' },
                ['span', { class: 'quote-icon' }, '❝'],
                ['blockquote', {}, node.attrs.text]
            ],
            [
                'div',
                { class: 'quote-meta' },
                ['span', { class: 'page-label' }, `Page ${node.attrs.pageNumber}`]
            ]
        ];
    },

    addNodeView() {
        return ReactNodeViewRenderer(PdfQuoteBlockComponent);
    },

    addCommands() {
        return {
            setPdfQuoteBlock:
                (attributes) =>
                    ({ commands }) => {
                        return commands.insertContent({
                            type: this.name,
                            attrs: attributes,
                        });
                    },
        };
    },
});
