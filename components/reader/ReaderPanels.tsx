import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import 'katex/dist/katex.min.css';
import katex from 'katex';
import { translatePaper, getTranslationStatus, chatWithPaper } from '@/lib/api';
import type { TranslationParagraph, TranslationBlock, TranslationStatus } from '@/lib/api';
import { Icon } from '../Icon';

// 面板组件通用属性
interface PanelProps {
    onMinimize?: () => void;
    onFullscreen?: () => void;
    isFullscreen?: boolean;
}

// --- 1. AI Study Assistant (研读助手) ---

interface ChatSession {
    id: string;
    title: string;
    preview: string;
    date: string;
}

const INITIAL_CHATS: ChatSession[] = [
    { id: '1', title: 'Transformer vs RNN', preview: '你能根据这篇论文解释一下 Transformer 和 RNN 的主要区别吗？', date: '10分钟前' },
    { id: '2', title: 'Attention Mechanism', preview: '详细解释自注意力机制的数学公式...', date: '2小时前' },
    { id: '3', title: 'Encoder-Decoder', preview: '为什么 Encoder 和 Decoder 需要不同的注意力掩码？', date: '昨天' },
];

export const StudyAssistantPanel: React.FC<PanelProps> = ({ onMinimize, onFullscreen, isFullscreen }) => {
    const { paperId } = useParams<{ paperId: string }>();
    const [view, setView] = useState<'list' | 'chat'>('list');
    const [chats, setChats] = useState<ChatSession[]>(INITIAL_CHATS);
    const [activeChatId, setActiveChatId] = useState<string | null>(null);

    // Chat State
    const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant', content: string }>>([]);
    const [inputValue, setInputValue] = useState('');
    const [isChatLoading, setIsChatLoading] = useState(false);
    const messagesEndRef = React.useRef<HTMLDivElement>(null);

    // Default Greeting
    useEffect(() => {
        if (view === 'chat' && messages.length === 0) {
            setMessages([{ role: 'assistant', content: '您好！我是您的 AI 研读助手。关于这篇论文，您有什么想问的吗？' }]);
        }
    }, [view]);

    // Scroll to bottom
    useEffect(() => {
        if (view === 'chat') {
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
    }, [messages, view]);

    // Selection Mode State
    const [isSelectionMode, setIsSelectionMode] = useState(false);
    const [selectedChatIds, setSelectedChatIds] = useState<Set<string>>(new Set());
    const [isDeleteConfirming, setIsDeleteConfirming] = useState(false);

    // Handlers
    const handleCreateChat = () => {
        const newId = Date.now().toString();
        const newChat: ChatSession = {
            id: newId,
            title: 'New Conversation',
            preview: 'Start a new topic...',
            date: 'Just now'
        };
        setChats([newChat, ...chats]);
        setActiveChatId(newId);
        setMessages([]); // Clear messages
        setView('chat');
    };

    const handleOpenChat = (id: string) => {
        setActiveChatId(id);
        setView('chat');
    };

    const toggleChatSelection = (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        const newSet = new Set(selectedChatIds);
        if (newSet.has(id)) newSet.delete(id);
        else newSet.add(id);
        setSelectedChatIds(newSet);
    };

    const handleDeleteSelected = () => {
        if (!isDeleteConfirming) {
            setIsDeleteConfirming(true);
            return;
        }
        setChats(prev => prev.filter(c => !selectedChatIds.has(c.id)));
        setIsSelectionMode(false);
        setSelectedChatIds(new Set());
        setIsDeleteConfirming(false);
    };

    const handleSend = async () => {
        if (!inputValue.trim() || !paperId || isChatLoading) return;

        const userMsg = { role: 'user' as const, content: inputValue };
        setMessages(prev => [...prev, userMsg]);
        setInputValue('');
        setIsChatLoading(true);

        try {
            const history = messages.map(m => ({ role: m.role, content: m.content }));
            const response = await chatWithPaper({
                question: userMsg.content,
                paperId,
                history
            });

            if (!response.ok || !response.body) throw new Error('Chat failed');

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let assistantMsg = { role: 'assistant' as const, content: '' };

            // Add initial empty assistant message
            setMessages(prev => [...prev, assistantMsg]);

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                const chunk = decoder.decode(value, { stream: true });
                const lines = chunk.split('\n');

                for (const line of lines) {
                    if (line.startsWith('data: ')) {
                        const data = line.slice(6);
                        if (data === '[DONE]') break;
                        try {
                            const parsed = JSON.parse(data);
                            if (parsed.content) {
                                assistantMsg = { ...assistantMsg, content: assistantMsg.content + parsed.content };
                                setMessages(prev => {
                                    const newMsgs = [...prev];
                                    newMsgs[newMsgs.length - 1] = assistantMsg;
                                    return newMsgs;
                                });
                            }
                        } catch (e) {
                            console.error('Error parsing SSE:', e);
                        }
                    }
                }
            }
        } catch (err) {
            console.error(err);
            setMessages(prev => [...prev, { role: 'assistant', content: '抱歉，遇到了一些问题，请稍后再试。' }]);
        } finally {
            setIsChatLoading(false);
        }
    };

    // --- LIST VIEW ---
    if (view === 'list') {
        return (
            <div className="flex flex-col h-full bg-background-light relative">
                <div className="px-8 py-6 flex items-end justify-between z-10 shrink-0 border-b border-[#e6e2df]/50 bg-background-light/95 backdrop-blur sticky top-0">
                    <div>
                        <h2 className="text-2xl font-bold text-ink flex items-center gap-2 font-display">
                            <Icon name="psychology" className="text-primary text-[28px] filled" />
                            AI 研读助手
                        </h2>
                        <p className="text-sm text-gray-500 mt-1 font-sans">Context-aware research companion</p>
                    </div>

                    {isSelectionMode ? (
                        <div className="flex items-center gap-2 animate-fade-in-up">
                            <span className="text-xs font-bold text-gray-500 mr-2 font-sans hidden sm:inline-block">已选 {selectedChatIds.size} 项</span>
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
                                    setSelectedChatIds(new Set());
                                    setIsDeleteConfirming(false);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-gray-100 border border-transparent text-gray-500 text-xs font-bold hover:bg-gray-200 transition-colors font-sans"
                            >
                                取消
                            </button>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => setIsSelectionMode(true)}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-ink text-xs font-bold shadow-sm hover:bg-gray-50 transition-colors font-sans"
                            >
                                <Icon name="checklist" className="text-[16px]" /> 管理
                            </button>
                            <button
                                onClick={handleCreateChat}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold shadow-sm hover:bg-primary-dark transition-colors font-sans"
                            >
                                <Icon name="add_comment" className="text-[16px]" /> 新对话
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

                <div className="flex-1 px-8 py-6 overflow-y-auto">
                    <div className="grid grid-cols-1 gap-4">
                        {/* New Chat Quick Access */}
                        {!isSelectionMode && (
                            <div
                                onClick={handleCreateChat}
                                className="p-4 border-2 border-dashed border-gray-300 rounded-xl flex items-center justify-center gap-2 cursor-pointer hover:bg-white/50 hover:border-primary/50 transition-all group min-h-[80px]"
                            >
                                <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center group-hover:bg-primary/10 transition-colors">
                                    <Icon name="add" className="text-gray-400 group-hover:text-primary text-xl" />
                                </div>
                                <span className="text-sm font-bold text-gray-400 font-sans group-hover:text-primary">开启新话题</span>
                            </div>
                        )}

                        {chats.map(chat => (
                            <div
                                key={chat.id}
                                onClick={(e) => isSelectionMode ? toggleChatSelection(e, chat.id) : handleOpenChat(chat.id)}
                                className={`bg-white rounded-xl shadow-sm transition-all border p-5 flex flex-col relative overflow-hidden group
                                ${isSelectionMode
                                        ? 'cursor-pointer'
                                        : 'cursor-pointer hover:shadow-md hover:border-primary/30'
                                    }
                                ${isSelectionMode && selectedChatIds.has(chat.id)
                                        ? 'border-primary ring-2 ring-primary/20 ring-offset-1 bg-primary/5'
                                        : 'border-gray-200'
                                    }
                            `}
                            >
                                {/* Selection Checkbox */}
                                {isSelectionMode && (
                                    <div className="absolute top-1/2 -translate-y-1/2 right-4 z-30">
                                        <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${selectedChatIds.has(chat.id) ? 'bg-primary border-primary' : 'bg-white border-gray-300'}`}>
                                            {selectedChatIds.has(chat.id) && <Icon name="check" className="text-white text-sm font-bold" />}
                                        </div>
                                    </div>
                                )}

                                <div className="flex justify-between items-start mb-2">
                                    <h3 className="font-display font-bold text-base text-ink">{chat.title}</h3>
                                    {!isSelectionMode && <span className="text-[10px] text-gray-400 font-sans bg-gray-50 px-2 py-0.5 rounded">{chat.date}</span>}
                                </div>
                                <p className="text-sm text-gray-500 font-sans line-clamp-2 leading-relaxed pr-8">
                                    {chat.preview}
                                </p>
                                {!isSelectionMode && (
                                    <div className="absolute right-4 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <Icon name="chevron_right" className="text-gray-400" />
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        );
    }

    // --- CHAT VIEW ---
    return (
        <div className="flex flex-col h-full relative animate-fade-in-up">
            <div className="px-8 py-5 flex items-center justify-between z-10 shrink-0 border-b border-[#e6e2df]/50 bg-background-light/95 backdrop-blur sticky top-0">
                <div className="flex items-center gap-4">
                    <button
                        onClick={() => setView('list')}
                        className="w-8 h-8 rounded-full hover:bg-gray-200/50 flex items-center justify-center transition-colors"
                    >
                        <Icon name="arrow_back" className="text-gray-600" />
                    </button>
                    <div>
                        <h2 className="text-lg font-bold text-ink flex items-center gap-2 font-display">
                            {chats.find(c => c.id === activeChatId)?.title || 'AI 研读助手'}
                        </h2>
                        <p className="text-xs text-gray-500 font-sans">Power by PaperViz AI</p>
                    </div>
                </div>
                {/* Reset Button Removed Here */}
                <div className="flex gap-2">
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
                            title="最小化"
                        >
                            <Icon name="chevron_right" className="text-[18px]" />
                        </button>
                    )}
                </div>
            </div>

            <div className="flex-1 px-8 pb-32 overflow-y-auto flex flex-col gap-6 pt-6">
                {messages.map((msg, idx) => (
                    <div key={idx} className={`max-w-[85%] ${msg.role === 'user' ? 'self-end' : 'self-start max-w-[95%]'}`}>
                        {msg.role === 'user' ? (
                            <div className="bg-white rounded-2xl rounded-tr-sm p-4 shadow-sm border border-gray-200 relative">
                                <p className="text-sm md:text-base text-gray-800 leading-relaxed font-sans">{msg.content}</p>
                                <div className="absolute -right-2 -top-2 w-6 h-6 rounded-full bg-gray-100 flex items-center justify-center border border-white shadow-sm">
                                    <Icon name="person" className="text-[14px] text-gray-500" />
                                </div>
                            </div>
                        ) : (
                            <div className="bg-[#FAF8F5] rounded-xl shadow-sm border border-[#e6e2df] overflow-hidden">
                                <div className="px-5 py-3 border-b border-[#eaddd7] flex items-center gap-2 bg-[#f4efeb]">
                                    <Icon name="psychology" className="text-primary text-[18px] filled" />
                                    <span className="text-[10px] font-bold font-sans uppercase tracking-wider text-primary">PaperViz AI</span>
                                </div>
                                <div className="p-6">
                                    <p className="text-base text-gray-800 leading-7 font-display whitespace-pre-wrap">{msg.content}</p>
                                </div>
                            </div>
                        )}
                    </div>
                ))}
                {isChatLoading && (
                    <div className="self-start max-w-[95%]">
                        <div className="bg-[#FAF8F5] rounded-xl shadow-sm border border-[#e6e2df] p-4 flex items-center gap-2">
                            <Icon name="sync" className="animate-spin text-primary" />
                            <span className="text-sm text-gray-500">Thinking...</span>
                        </div>
                    </div>
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Input Area (Rounded Pill) */}
            <div className="absolute bottom-0 left-0 w-full px-8 pb-6 pt-6 bg-gradient-to-t from-background-light via-background-light to-transparent z-20">
                <div className="relative w-full max-w-3xl mx-auto">
                    <div className="bg-white rounded-full shadow-[0_2px_12px_rgba(0,0,0,0.08)] border border-primary/10 px-2 py-1.5 flex items-center gap-2 w-full transition-all focus-within:shadow-[0_4px_20px_rgba(160,82,45,0.15)] focus-within:border-primary/30">
                        <div className="pl-4 pr-2 text-primary/60">
                            <Icon name="auto_awesome" className="text-xl" />
                        </div>
                        <input
                            type="text"
                            value={inputValue}
                            onChange={(e) => setInputValue(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                            className="flex-1 bg-transparent border-none focus:ring-0 text-ink placeholder-gray-400 text-sm font-sans px-2"
                            placeholder="向 PaperViz 提问..."
                            disabled={isChatLoading}
                        />
                        <button
                            onClick={handleSend}
                            disabled={!inputValue.trim() || isChatLoading}
                            className="bg-primary hover:bg-primary-dark disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-full px-5 py-2 text-sm font-bold transition-colors shadow-sm flex items-center gap-1.5 active:translate-y-px"
                        >
                            <span>发送</span>
                            <Icon name="arrow_upward" className="text-base" />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

// --- 2. Inspiration Notes (灵感便笺) ---
// 已拆分为独立组件文件
export { InspirationNotesPanel } from './InspirationNotesPanel';

// --- 4. BilingualPanel (双语透镜) v3 ---
type DisplayMode = 'bilingual' | 'chinese';

/**
 * 将 HTML 字符串中的 LaTeX 表达式（$ ... $ 和 $$ ... $$）渲染为 KaTeX HTML
 */
function renderLatexInHtml(html: string): string {
    // Display math: $$ ... $$
    html = html.replace(/\$\$([\s\S]+?)\$\$/g, (_, math) => {
        try {
            return katex.renderToString(math.trim(), { displayMode: true, throwOnError: false });
        } catch { return `$$${math}$$`; }
    });
    // Inline math: $ ... $ (not $$)
    html = html.replace(/(?<!\$)\$(?!\$)([^\$\n]+?)\$(?!\$)/g, (_, math) => {
        try {
            return katex.renderToString(math.trim(), { displayMode: false, throwOnError: false });
        } catch { return `$${math}$`; }
    });
    return html;
}

interface BilingualPanelProps extends PanelProps {
    onScrollSync?: (paragraphIndex: number) => void;
}

/**
 * 判断 block 是否是 v3 结构化格式
 */
function isV3Block(block: any): block is TranslationBlock {
    return block && typeof block.type === 'string' && ['heading', 'paragraph', 'figure'].includes(block.type);
}

/**
 * 渲染单个 heading block
 */
const HeadingBlock: React.FC<{ block: TranslationBlock; mode: DisplayMode }> = ({ block, mode }) => {
    const level = block.level || 2;
    const en = block.en || '';
    const zh = block.zh || '';

    const sizeClass = level === 1
        ? 'text-2xl font-display'
        : level === 2
            ? 'text-xl font-display'
            : 'text-lg font-display';

    const renderInline = (text: string) => (
        <ReactMarkdown
            remarkPlugins={[remarkMath, remarkGfm]}
            rehypePlugins={[rehypeKatex, rehypeRaw]}
            components={{ p: ({ children }) => <>{children}</> }}
        >
            {text}
        </ReactMarkdown>
    );

    return (
        <div className="mb-2 mt-6 first:mt-0">
            {mode === 'bilingual' && en && (
                <div className={`font-bold text-ink ${sizeClass} ${level <= 2 ? 'border-b border-primary/10 pb-2' : ''}`}>
                    {renderInline(en)}
                </div>
            )}
            {(mode === 'bilingual' || mode === 'chinese') && (
                <div className={`font-bold ${sizeClass} ${mode === 'bilingual' ? 'text-primary/80 mt-1' : 'text-ink'} ${mode === 'chinese' && level <= 2 ? 'border-b border-primary/10 pb-2' : ''}`}>
                    {renderInline(zh || en)}
                </div>
            )}
        </div>
    );
};

/**
 * 渲染单个 paragraph block
 * 支持普通文本和 HTML 内容（<div><img>、<table> 等）
 */
const ParagraphBlock: React.FC<{ block: TranslationBlock; mode: DisplayMode; idx: number }> = ({ block, mode, idx }) => {
    const [enlargedImg, setEnlargedImg] = useState<string | null>(null);
    const en = block.en || '';
    const zh = block.zh || '';

    // 检测是否为 HTML 内容（图片/表格/div）
    const isHtml = (text: string) => /^<(div|table|img)\s/i.test(text.trim());
    const enIsHtml = isHtml(en);
    const zhIsHtml = isHtml(zh);

    // ReactMarkdown 内联渲染（支持 LaTeX）
    const renderRichText = (text: string, className?: string) => (
        <div className={className}>
            <ReactMarkdown
                remarkPlugins={[remarkMath, remarkGfm]}
                rehypePlugins={[rehypeKatex, rehypeRaw]}
                components={{
                    p: ({ children }) => <p className="mb-0 last:mb-0">{children}</p>,
                }}
            >
                {text}
            </ReactMarkdown>
        </div>
    );

    // 如果是 <div><img> 则提取图片并正确渲染
    const renderHtmlBlock = (html: string) => {
        const imgMatch = html.match(/<img\s[^>]*src="([^"]+)"[^>]*>/i);
        if (imgMatch) {
            const url = imgMatch[1];
            return (
                <figure className="my-3 flex flex-col items-center">
                    <div className="w-full flex justify-center cursor-zoom-in" onClick={() => setEnlargedImg(url)}>
                        <img src={url} alt="" className="max-w-full h-auto object-contain" loading="lazy" />
                    </div>
                </figure>
            );
        }
        // 表格或其他 HTML（预处理 LaTeX）
        if (html.trim().startsWith('<table')) {
            return (
                <div className="my-3 overflow-x-auto rounded-xl border border-gray-200 shadow-sm bg-white">
                    <div className="md-table-wrap" dangerouslySetInnerHTML={{ __html: renderLatexInHtml(html) }} />
                </div>
            );
        }
        // 通用 div（caption 等）
        const textOnly = html.replace(/<[^>]+>/g, '').trim();
        if (textOnly) {
            return <p className="text-sm text-gray-500 text-center">{textOnly}</p>;
        }
        return null;
    };

    if (enIsHtml || zhIsHtml) {
        return (
            <>
                <div className="px-4">
                    {mode === 'bilingual' && enIsHtml && renderHtmlBlock(en)}
                    {(mode === 'bilingual' || mode === 'chinese') && zhIsHtml && renderHtmlBlock(zh)}
                    {/* 如果只有一侧是 HTML，另一侧正常渲染文本 */}
                    {mode === 'bilingual' && !enIsHtml && en && renderRichText(en, 'text-base text-ink font-display leading-relaxed text-justify')}
                    {(mode === 'bilingual' || mode === 'chinese') && !zhIsHtml && zh && renderRichText(zh, 'text-base text-gray-600 font-wenkai leading-relaxed text-justify')}
                </div>
                {enlargedImg && (
                    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center cursor-zoom-out" onClick={() => setEnlargedImg(null)}>
                        <img src={enlargedImg} alt="" className="max-w-[90vw] max-h-[90vh] object-contain rounded-lg shadow-2xl" />
                    </div>
                )}
            </>
        );
    }

    return (
        <div className="group hover:bg-white hover:shadow-sm rounded-xl p-4 transition-all border border-transparent hover:border-gray-100">
            {mode === 'bilingual' && (
                <div className="text-base text-ink font-display leading-relaxed text-justify">
                    {renderRichText(en)}
                </div>
            )}
            {mode === 'bilingual' && zh && (
                <div className="mt-3 pl-4 border-l-2 border-primary/20 group-hover:border-primary transition-colors">
                    <div className="text-base text-gray-600 font-wenkai leading-relaxed text-justify">
                        {renderRichText(zh)}
                    </div>
                </div>
            )}
            {mode === 'chinese' && (
                <div className="text-base text-ink font-wenkai leading-[1.9] text-justify">
                    {renderRichText(zh || en)}
                </div>
            )}
        </div>
    );
};

/**
 * 渲染 figure block（图片）
 */
const FigureBlock: React.FC<{ block: TranslationBlock; mode: DisplayMode }> = ({ block, mode }) => {
    const [enlarged, setEnlarged] = useState(false);
    const url = block.image_url || '';
    const caption = block.caption || '';
    const zhCaption = block.zh || caption;

    if (!url) return null;

    return (
        <>
            <div className="my-4 bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                <div
                    className="flex items-center justify-center p-4 cursor-zoom-in bg-gray-50"
                    onClick={() => setEnlarged(true)}
                >
                    <img
                        src={url}
                        alt={caption}
                        className="max-w-full h-auto object-contain rounded"
                        loading="lazy"
                    />
                </div>
                {(caption || zhCaption) && (
                    <div className="px-4 py-2 border-t border-gray-100 bg-white">
                        {mode === 'bilingual' && caption && (
                            <p className="text-sm text-gray-500 font-sans text-center">{caption}</p>
                        )}
                        {(mode === 'bilingual' || mode === 'chinese') && zhCaption && zhCaption !== caption && (
                            <p className="text-sm text-primary/70 font-sans text-center">{zhCaption}</p>
                        )}
                    </div>
                )}
            </div>
            {/* 放大模态框 */}
            {enlarged && (
                <div
                    className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center cursor-zoom-out"
                    onClick={() => setEnlarged(false)}
                >
                    <img
                        src={url}
                        alt={caption}
                        className="max-w-[90vw] max-h-[90vh] object-contain rounded-lg shadow-2xl"
                    />
                </div>
            )}
        </>
    );
};

/**
 * ReactMarkdown 渲染器 — 用于 md_v3 schema
 * 支持 LaTeX 公式、GFM 表格、HTML 标签、图片
 */
const MarkdownRenderer: React.FC<{
    markdownContent: string;
    markdownZh: string;
    mode: DisplayMode;
}> = ({ markdownContent, markdownZh, mode }) => {
    const [enlargedImg, setEnlargedImg] = useState<string | null>(null);

    const mdComponents: Record<string, React.FC<any>> = React.useMemo(() => ({
        img: ({ src, alt, ...props }: any) => (
            <figure className="my-5 flex flex-col items-center">
                <div className="w-full flex justify-center cursor-zoom-in" onClick={() => setEnlargedImg(src || '')}>
                    <img
                        src={src}
                        alt={alt || ''}
                        className="max-w-full h-auto object-contain"
                        loading="lazy"
                        {...props}
                    />
                </div>
                {alt && !/^image$/i.test(alt) && (
                    <figcaption className="mt-2 px-6 text-center text-sm text-gray-600 leading-relaxed font-sans">
                        {alt}
                    </figcaption>
                )}
            </figure>
        ),
        table: ({ children, ...props }: any) => (
            <div className="my-4 overflow-x-auto rounded-xl border border-gray-200 shadow-sm bg-white">
                <table className="md-table w-full border-collapse text-sm leading-relaxed" {...props}>
                    {children}
                </table>
            </div>
        ),
        th: ({ children, ...props }: any) => {
            const processed = React.Children.map(children, child =>
                typeof child === 'string' && child.includes('$')
                    ? <span dangerouslySetInnerHTML={{ __html: renderLatexInHtml(child) }} />
                    : child
            );
            return <th className="px-3 py-2 border border-gray-200 bg-gray-50 font-semibold text-center" {...props}>{processed}</th>;
        },
        td: ({ children, ...props }: any) => {
            const processed = React.Children.map(children, child =>
                typeof child === 'string' && child.includes('$')
                    ? <span dangerouslySetInnerHTML={{ __html: renderLatexInHtml(child) }} />
                    : child
            );
            return <td className="px-3 py-2 border border-gray-200 text-center" {...props}>{processed}</td>;
        },
        tr: ({ children, ...props }: any) => (
            <tr className="even:bg-gray-50 hover:bg-gray-100" {...props}>{children}</tr>
        ),
        h1: ({ children }: any) => (
            <h1 className="text-2xl font-bold font-display text-ink mt-6 mb-2 first:mt-0 border-b border-primary/10 pb-2">{children}</h1>
        ),
        h2: ({ children }: any) => (
            <h2 className="text-xl font-bold font-display text-ink mt-6 mb-2 border-b border-primary/10 pb-2">{children}</h2>
        ),
        h3: ({ children }: any) => (
            <h3 className="text-lg font-bold font-display text-ink mt-5 mb-2">{children}</h3>
        ),
        h4: ({ children }: any) => (
            <h4 className="text-base font-bold font-display text-ink mt-4 mb-1">{children}</h4>
        ),
        p: ({ children }: any) => (
            <p className={`text-base leading-relaxed text-justify mb-3 ${mode === 'chinese' ? 'text-ink font-wenkai leading-[1.9]' : 'text-ink font-display'}`}>
                {children}
            </p>
        ),
        blockquote: ({ children }: any) => (
            <blockquote className="pl-4 border-l-2 border-primary/20 my-3 text-gray-600">
                {children}
            </blockquote>
        ),
        hr: () => <hr className="border-t border-gray-200 my-4" />,
        ul: ({ children }: any) => <ul className="list-disc pl-6 mb-3 space-y-1">{children}</ul>,
        ol: ({ children }: any) => <ol className="list-decimal pl-6 mb-3 space-y-1">{children}</ol>,
        li: ({ children }: any) => <li className="text-base leading-relaxed">{children}</li>,
        code: ({ inline, className, children, ...props }: any) => {
            if (inline) {
                return <code className="px-1.5 py-0.5 rounded bg-gray-100 text-sm font-mono text-primary" {...props}>{children}</code>;
            }
            return (
                <pre className="my-3 p-4 bg-gray-50 rounded-xl border border-gray-200 overflow-x-auto">
                    <code className={`text-sm font-mono ${className || ''}`} {...props}>{children}</code>
                </pre>
            );
        },
        a: ({ href, children }: any) => (
            <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline hover:text-primary-dark">{children}</a>
        ),
    }), [mode, setEnlargedImg]);

    const renderMarkdown = (text: string) => (
        <ReactMarkdown
            remarkPlugins={[remarkMath, remarkGfm]}
            rehypePlugins={[rehypeKatex, rehypeRaw]}
            components={mdComponents}
        >
            {text}
        </ReactMarkdown>
    );

    // 将 Markdown 按段落拆分（双空行分隔），用于双语交替渲染
    const splitIntoBlocks = (md: string): string[] => {
        if (!md) return [];
        return md.split(/\n{2,}/).filter(s => s.trim());
    };

    return (
        <>
            {mode === 'bilingual' ? (() => {
                const enBlocks = splitIntoBlocks(markdownContent);
                const zhBlocks = splitIntoBlocks(markdownZh);
                const maxLen = Math.max(enBlocks.length, zhBlocks.length);
                return (
                    <div className="space-y-2">
                        {Array.from({ length: maxLen }).map((_, i) => (
                            <div key={i} className="group hover:bg-white hover:shadow-sm rounded-xl p-4 transition-all border border-transparent hover:border-gray-100">
                                {enBlocks[i] && (
                                    <div className="font-display">{renderMarkdown(enBlocks[i])}</div>
                                )}
                                {zhBlocks[i] && (
                                    <div className="mt-2 pl-4 border-l-2 border-primary/20 group-hover:border-primary transition-colors font-wenkai">
                                        {renderMarkdown(zhBlocks[i])}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                );
            })() : (
                <div className="font-wenkai">{renderMarkdown(markdownZh || markdownContent)}</div>
            )}
            {enlargedImg && (
                <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center cursor-zoom-out" onClick={() => setEnlargedImg(null)}>
                    <img src={enlargedImg} alt="" className="max-w-[90vw] max-h-[90vh] object-contain rounded-lg shadow-2xl" />
                </div>
            )}
        </>
    );
};

export const BilingualPanel: React.FC<BilingualPanelProps> = ({ onMinimize, onFullscreen, isFullscreen, onScrollSync }) => {
    const { paperId } = useParams<{ paperId: string }>();
    const [status, setStatus] = useState<TranslationStatus>('not_found');
    const [blocks, setBlocks] = useState<TranslationBlock[]>([]);
    const [legacyParagraphs, setLegacyParagraphs] = useState<TranslationParagraph[]>([]);
    const [schemaVersion, setSchemaVersion] = useState<string>('v1');
    const [markdownZh, setMarkdownZh] = useState<string>('');
    const [markdownContent, setMarkdownContent] = useState<string>('');
    const [translatedCount, setTranslatedCount] = useState(0);
    const [totalParagraphs, setTotalParagraphs] = useState(0);
    const [loading, setLoading] = useState(true);
    const [displayMode, setDisplayMode] = useState<DisplayMode>('bilingual');
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const paragraphRefs = useRef<(HTMLDivElement | null)[]>([]);

    // 是否正在执行翻译流程（用于防止轮询时 not_found 跳回）
    const isTranslatingRef = useRef(false);

    // 加载翻译状态
    const checkStatus = useCallback(async () => {
        if (!paperId) return;
        try {
            const res = await getTranslationStatus(paperId);
            if (res.status === 'not_found' && isTranslatingRef.current) {
                return;
            }
            setStatus(res.status);
            setTranslatedCount(res.translated_count || 0);
            setTotalParagraphs(res.total_paragraphs || 0);

            if (res.status === 'completed') {
                const version = res.schema_version || 'v1';
                setSchemaVersion(version);

                // 存储 Markdown 数据（md_v3）
                if (res.markdown_zh) setMarkdownZh(res.markdown_zh);
                if (res.markdown_content) setMarkdownContent(res.markdown_content);

                // blocks 数据
                if (res.paragraphs && res.paragraphs.length > 0) {
                    if ((version === 'v3' || version === 'md_v3') && isV3Block(res.paragraphs[0])) {
                        setBlocks(res.paragraphs as TranslationBlock[]);
                        setLegacyParagraphs([]);
                    } else {
                        // v1 兼容：旧格式 {en, zh}
                        setLegacyParagraphs(res.paragraphs as TranslationParagraph[]);
                        setBlocks([]);
                    }
                }
                stopPolling();
                isTranslatingRef.current = false;
            } else if (res.status === 'failed') {
                setErrorMsg(res.error_message || '翻译失败');
                stopPolling();
                isTranslatingRef.current = false;
            }
        } catch {
            // 静默处理
        } finally {
            setLoading(false);
        }
    }, [paperId]);

    const stopPolling = useCallback(() => {
        if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
        }
    }, []);

    const startPolling = useCallback(() => {
        stopPolling();
        pollTimerRef.current = setInterval(() => {
            checkStatus();
        }, 3000);
    }, [checkStatus, stopPolling]);

    useEffect(() => {
        checkStatus();
        return () => stopPolling();
    }, [paperId]);

    const handleStartTranslate = async () => {
        if (!paperId) return;
        isTranslatingRef.current = true;
        setStatus('extracting');
        setErrorMsg(null);
        try {
            const res = await translatePaper(paperId);
            setStatus(res.status || 'extracting');
            startPolling();
        } catch (err: any) {
            isTranslatingRef.current = false;
            setErrorMsg(err.message || '翻译服务不可用');
            setStatus('failed');
        }
    };

    const handleRetry = () => {
        setErrorMsg(null);
        handleStartTranslate();
    };

    const statusLabel: Record<string, string> = {
        extracting: '正在提取论文内容...',
        translating: '正在进行 AI 翻译...',
        pending: '翻译排队中...',
    };

    const isProcessing = status === 'extracting' || status === 'translating' || status === 'pending';
    const hasContent = (blocks.length > 0) || (legacyParagraphs.length > 0) || !!markdownZh;

    return (
        <div className="flex flex-col h-full bg-background-light relative">
            {/* 顶栏 */}
            <div className="px-6 py-5 flex items-end justify-between z-10 shrink-0 border-b border-dashed border-[#e6e2df] bg-background-light/95 backdrop-blur sticky top-0">
                <div>
                    <h2 className="text-2xl font-bold text-ink flex items-center gap-2 font-display">
                        <Icon name="translate" className="text-primary text-[28px]" />
                        双语透镜
                    </h2>
                    <p className="text-sm text-gray-500 mt-1 font-sans">Full-text translation alignment</p>
                </div>
                <div className="flex items-center gap-1.5">
                    {/* 全屏按钮（左侧） */}
                    {onFullscreen && (
                        <button
                            onClick={onFullscreen}
                            className="w-8 h-8 rounded-full bg-white border border-gray-200 shadow-sm hover:bg-gray-50 flex items-center justify-center text-gray-500 hover:text-primary transition-colors"
                            title="全屏显示"
                        >
                            <Icon name="chevron_left" className="text-[18px]" />
                        </button>
                    )}
                    {/* 显示模式切换（翻译完成后显示） */}
                    {status === 'completed' && hasContent && (
                        <div className="flex bg-gray-100 rounded-full p-0.5 border border-gray-200">
                            <button
                                onClick={() => setDisplayMode('bilingual')}
                                className={`px-3 py-1 rounded-full text-xs font-bold transition-all font-sans ${
                                    displayMode === 'bilingual'
                                        ? 'bg-white text-primary shadow-sm'
                                        : 'text-gray-500 hover:text-gray-700'
                                }`}
                            >
                                双语
                            </button>
                            <button
                                onClick={() => setDisplayMode('chinese')}
                                className={`px-3 py-1 rounded-full text-xs font-bold transition-all font-sans ${
                                    displayMode === 'chinese'
                                        ? 'bg-white text-primary shadow-sm'
                                        : 'text-gray-500 hover:text-gray-700'
                                }`}
                            >
                                中文
                            </button>
                        </div>
                    )}
                    {onMinimize && (
                        <button
                            onClick={onMinimize}
                            className="w-8 h-8 rounded-full bg-white border border-gray-200 shadow-sm hover:bg-gray-50 flex items-center justify-center text-gray-500 hover:text-primary transition-colors"
                            title="最小化"
                        >
                            <Icon name="chevron_right" className="text-[18px]" />
                        </button>
                    )}
                </div>
            </div>

            {/* 内容区 */}
            <div ref={contentRef} className="flex-1 overflow-y-auto p-6 space-y-1">
                {loading ? (
                    <div className="flex justify-center p-8 text-gray-400">
                        <Icon name="sync" className="animate-spin mr-2" /> 检查翻译状态...
                    </div>
                ) : status === 'not_found' ? (
                    /* ========== 确认翻译引导卡片 ========== */
                    <div className="flex flex-col items-center justify-center h-full py-12 animate-fade-in-up">
                        <div className="bg-white rounded-2xl shadow-xl border border-primary/10 p-8 max-w-md w-full text-center">
                            <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-5 border border-primary/20">
                                <Icon name="g_translate" className="text-4xl text-primary" />
                            </div>
                            <h3 className="text-xl font-bold text-ink font-display mb-2">全文翻译</h3>
                            <p className="text-gray-500 font-sans text-sm leading-relaxed mb-2">
                                点击下方按钮，系统将自动提取论文内容并翻译为中文。
                            </p>
                            <p className="text-gray-400 font-sans text-xs leading-relaxed mb-6">
                                v3 全新升级：结构化提取标题 · 嵌入论文图片 · 智能双语混排
                            </p>
                            <button
                                onClick={handleStartTranslate}
                                className="px-8 py-2.5 rounded-full bg-primary text-white text-sm font-bold shadow-tactile hover:bg-primary-dark transition-all active:translate-y-px font-sans flex items-center gap-2 mx-auto"
                            >
                                <Icon name="g_translate" className="text-base" />
                                确认翻译全文
                            </button>
                            <p className="text-gray-400 font-sans text-[11px] mt-4 leading-relaxed">
                                <Icon name="info" className="text-xs align-text-bottom mr-0.5" />
                                翻译过程可能需要 30~90 秒，期间可切换其他功能
                            </p>
                        </div>
                    </div>
                ) : isProcessing ? (
                    /* ========== 翻译进行中动画 + 进度条 ========== */
                    <div className="flex flex-col items-center justify-center h-full py-12 animate-fade-in-up">
                        <div className="relative w-32 h-32 mb-8">
                            <div className="absolute inset-0 rounded-full border-4 border-primary/10 border-t-primary animate-spin" style={{ animationDuration: '2s' }} />
                            <div className="absolute inset-3 rounded-full border-4 border-transparent border-b-primary/40 animate-spin" style={{ animationDuration: '1.5s', animationDirection: 'reverse' }} />
                            <div className="absolute inset-0 flex items-center justify-center">
                                <Icon name="g_translate" className="text-3xl text-primary" />
                            </div>
                        </div>
                        <h3 className="text-lg font-bold text-ink font-display mb-2">
                            {statusLabel[status] || '处理中...'}
                        </h3>
                        <p className="text-sm text-gray-500 font-sans mb-4 text-center max-w-xs">
                            {status === 'extracting' && '正在提取论文内容：标题、段落、图片...'}
                            {status === 'translating' && '正在使用 AI 模型将全文翻译为中文...'}
                            {status === 'pending' && '翻译任务已加入队列，即将开始...'}
                        </p>
                        {/* 翻译进度条 */}
                        {status === 'translating' && totalParagraphs > 0 && (
                            <div className="w-full max-w-xs mb-4">
                                <div className="flex justify-between text-xs text-gray-500 font-sans mb-1">
                                    <span>翻译进度</span>
                                    <span>{translatedCount}/{totalParagraphs} 段</span>
                                </div>
                                <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                                    <div
                                        className="h-full bg-primary rounded-full transition-all duration-500"
                                        style={{ width: `${Math.min(100, (translatedCount / totalParagraphs) * 100)}%` }}
                                    />
                                </div>
                            </div>
                        )}
                        <p className="text-xs text-gray-400 font-sans">
                            <Icon name="info" className="text-xs align-text-bottom mr-0.5" />
                            您可以先切换到其他功能，翻译完成后回来即可查看
                        </p>
                        <div className="w-full max-w-lg mt-10 space-y-4 opacity-40">
                            {[85, 70, 90, 60, 80].map((w, i) => (
                                <div key={i} className="space-y-2">
                                    <div className="h-3 bg-gray-200 rounded-full animate-pulse" style={{ width: `${w}%`, animationDelay: `${i * 0.15}s` }} />
                                    <div className="h-3 bg-gray-200 rounded-full animate-pulse" style={{ width: `${w - 15}%`, animationDelay: `${i * 0.15 + 0.05}s` }} />
                                </div>
                            ))}
                        </div>
                    </div>
                ) : status === 'failed' ? (
                    /* ========== 翻译失败 ========== */
                    <div className="flex flex-col items-center justify-center h-full py-12 animate-fade-in-up">
                        <div className="bg-white rounded-2xl shadow-xl border border-red-100 p-8 max-w-md w-full text-center">
                            <div className="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-4 border border-red-100">
                                <Icon name="error" className="text-3xl text-red-500" />
                            </div>
                            <h3 className="text-lg font-bold text-ink font-display mb-2">翻译未完成</h3>
                            <p className="text-gray-500 font-sans text-sm leading-relaxed mb-2">
                                {errorMsg || '翻译过程中遇到了问题'}
                            </p>
                            <p className="text-gray-400 font-sans text-xs leading-relaxed mb-6">
                                可能是网络波动或服务暂时繁忙，请稍后重试。
                            </p>
                            <button
                                onClick={handleRetry}
                                className="px-6 py-2 rounded-full bg-primary text-white text-sm font-bold shadow-sm hover:bg-primary-dark transition-all font-sans flex items-center gap-2 mx-auto"
                            >
                                <Icon name="refresh" className="text-base" />
                                重新翻译
                            </button>
                        </div>
                    </div>
                ) : status === 'completed' && hasContent ? (
                    /* ========== md_v3 Markdown优先 / v3 blocks / v1 兼容 ========== */
                    <>
                        {schemaVersion === 'md_v3' && markdownZh ? (
                            /* md_v3: Markdown 渲染（带图片、标题层级） */
                            <MarkdownRenderer
                                markdownContent={markdownContent}
                                markdownZh={markdownZh}
                                mode={displayMode}
                            />
                        ) : blocks.length > 0 ? (
                            /* v3: 结构化 blocks 渲染 */
                            blocks.map((block, idx) => {
                                if (block.type === 'heading') {
                                    return <HeadingBlock key={idx} block={block} mode={displayMode} />;
                                }
                                if (block.type === 'figure') {
                                    return <FigureBlock key={idx} block={block} mode={displayMode} />;
                                }
                                return <ParagraphBlock key={idx} block={block} mode={displayMode} idx={idx} />;
                            })
                        ) : (
                            /* v1 兼容: 旧的 {en, zh} 段落 */
                            legacyParagraphs.map((para, idx) => (
                                <div
                                    key={idx}
                                    ref={(el) => { paragraphRefs.current[idx] = el; }}
                                    data-para-idx={idx}
                                    className="group hover:bg-white hover:shadow-sm rounded-xl p-4 transition-all border border-transparent hover:border-gray-100"
                                >
                                    {displayMode === 'bilingual' && (
                                        <p className="text-base text-ink font-display leading-relaxed mb-3 text-justify">
                                            {para.en}
                                        </p>
                                    )}
                                    {displayMode === 'bilingual' && para.zh && (
                                        <div className="pl-4 border-l-2 border-primary/20 group-hover:border-primary transition-colors">
                                            <p className="text-base text-gray-600 font-wenkai leading-relaxed text-justify">
                                                {para.zh}
                                            </p>
                                        </div>
                                    )}
                                    {displayMode === 'chinese' && (
                                        <p className="text-base text-ink font-wenkai leading-[1.9] text-justify">
                                            {para.zh || para.en}
                                        </p>
                                    )}
                                </div>
                            ))
                        )}
                    </>
                ) : (
                    <div className="text-center p-8 text-gray-400 font-sans">
                        <p>暂无翻译数据</p>
                    </div>
                )}
            </div>
        </div>
    );
}

// --- 5. VisionPanel (论文视界) ---
export const VisionPanel: React.FC<PanelProps> = ({ onMinimize, onFullscreen, isFullscreen }) => {
    return (
        <div className="flex flex-col h-full bg-background-light relative">
            <div className="px-8 py-6 flex items-end justify-between z-10 shrink-0 border-b border-dashed border-[#e6e2df] bg-background-light/95 backdrop-blur sticky top-0">
                <div>
                    <h2 className="text-2xl font-bold text-ink flex items-center gap-2 font-display">
                        <Icon name="visibility" className="text-primary text-[28px]" />
                        论文视界
                    </h2>
                    <p className="text-sm text-gray-500 mt-1 font-sans">Visual figures and tables</p>
                </div>
                <div className="flex items-center gap-1.5">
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
                            title="最小化"
                        >
                            <Icon name="chevron_right" className="text-[18px]" />
                        </button>
                    )}
                </div>
            </div>

            <div className="flex-1 overflow-hidden relative flex flex-col items-center justify-center">
                {/* Visual Demo Placeholder Background */}
                <div className="absolute inset-0 z-0 p-8 opacity-40 blur-sm pointer-events-none select-none">
                    <div className="w-full h-full border border-dashed border-gray-300 rounded-2xl p-6 flex flex-col gap-6">
                        <div className="flex gap-4">
                            <div className="w-2/3 h-48 bg-white rounded-lg shadow-sm border border-gray-200"></div>
                            <div className="w-1/3 h-48 bg-white rounded-lg shadow-sm border border-gray-200"></div>
                        </div>
                        <div className="w-full h-64 bg-white rounded-lg shadow-sm border border-gray-200 flex items-center justify-center">
                            <Icon name="show_chart" className="text-6xl text-gray-200" />
                        </div>
                    </div>
                </div>

                {/* Construction Notice */}
                <div className="relative z-10 bg-white/90 backdrop-blur-md shadow-xl rounded-2xl p-8 border border-primary/20 text-center max-w-sm mx-4 animate-fade-in-up">
                    <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4 border border-primary/20">
                        <Icon name="construction" className="text-3xl text-primary" />
                    </div>
                    <h3 className="text-xl font-bold text-ink font-display mb-2">正在开发中</h3>
                    <p className="text-gray-500 font-sans text-sm leading-relaxed mb-6">
                        PaperViz 的深度可视化功能即将上线。敬请期待更直观的论文结构解析与数据图表交互。
                    </p>
                    <button className="px-6 py-2 rounded-full bg-primary text-white text-sm font-bold shadow-tactile hover:bg-primary-dark transition-all active:translate-y-px font-sans">
                        订阅更新通知
                    </button>
                </div>
            </div>
        </div>
    )
}