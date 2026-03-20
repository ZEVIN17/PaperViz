import { Extension } from '@tiptap/react';

/**
 * FontSize — 自定义 Tiptap 扩展
 * 
 * 通过 TextStyle 标记实现字体大小的增减控制。
 * 默认大小 16px，支持范围 12px - 36px。
 */

// 默认字号范围
const MIN_SIZE = 12;
const MAX_SIZE = 36;
const DEFAULT_SIZE = 16;
const STEP = 2;

// 声明命令类型
declare module '@tiptap/react' {
    interface Commands<ReturnType> {
        increaseFontSize: () => ReturnType;
        decreaseFontSize: () => ReturnType;
        setFontSize: (size: string) => ReturnType;
        unsetFontSize: () => ReturnType;
    }
}

export const FontSize = Extension.create({
    name: 'fontSize',

    addGlobalAttributes() {
        return [
            {
                types: ['textStyle'],
                attributes: {
                    fontSize: {
                        default: null,
                        parseHTML: (element: HTMLElement) => element.style.fontSize?.replace('px', '') || null,
                        renderHTML: (attributes: Record<string, unknown>) => {
                            if (!attributes.fontSize) return {};
                            // 同时设置行高以确保光标大小正确跟随字体大小
                            return { style: `font-size: ${attributes.fontSize}px; line-height: normal` };
                        },
                    },
                },
            },
        ];
    },

    addCommands() {
        return {
            increaseFontSize: () => ({ chain, editor }) => {
                const { fontSize } = editor.getAttributes('textStyle');
                const current = fontSize ? parseInt(fontSize) : DEFAULT_SIZE;
                const next = Math.min(current + STEP, MAX_SIZE);
                return chain().setMark('textStyle', { fontSize: next }).run();
            },
            decreaseFontSize: () => ({ chain, editor }) => {
                const { fontSize } = editor.getAttributes('textStyle');
                const current = fontSize ? parseInt(fontSize) : DEFAULT_SIZE;
                const next = Math.max(current - STEP, MIN_SIZE);
                return chain().setMark('textStyle', { fontSize: next }).run();
            },
            setFontSize: (size: string) => ({ chain }) => {
                return chain().setMark('textStyle', { fontSize: parseInt(size) }).run();
            },
            unsetFontSize: () => ({ chain }) => {
                return chain().setMark('textStyle', { fontSize: null }).run();
            },
        };
    },
});
