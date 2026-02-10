import React, { useState } from 'react';
import { Icon } from '../Icon';

// 面板组件通用属性
interface PanelProps {
    onMinimize?: () => void;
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

export const StudyAssistantPanel: React.FC<PanelProps> = ({ onMinimize }) => {
    const [view, setView] = useState<'list' | 'chat'>('list');
    const [chats, setChats] = useState<ChatSession[]>(INITIAL_CHATS);
    const [activeChatId, setActiveChatId] = useState<string | null>(null);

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
                        <p className="text-xs text-gray-500 font-sans">PaperViz AI Model 3.5</p>
                    </div>
                </div>
                {/* Reset Button Removed Here */}
                <div className="flex gap-2"></div>
            </div>

            <div className="flex-1 px-8 pb-32 overflow-y-auto flex flex-col gap-6 pt-6">
                {/* User Message */}
                <div className="self-end max-w-[85%]">
                    <div className="bg-white rounded-2xl rounded-tr-sm p-4 shadow-sm border border-gray-200 relative">
                        <p className="text-sm md:text-base text-gray-800 leading-relaxed font-sans">
                            你能根据这篇论文解释一下 Transformer 和 RNN 的主要区别吗？
                        </p>
                        <div className="absolute -right-2 -top-2 w-6 h-6 rounded-full bg-gray-100 flex items-center justify-center border border-white shadow-sm">
                            <Icon name="person" className="text-[14px] text-gray-500" />
                        </div>
                    </div>
                </div>

                {/* AI Response */}
                <div className="self-start max-w-[95%]">
                    <div className="bg-[#FAF8F5] rounded-xl shadow-sm border border-[#e6e2df] overflow-hidden">
                        <div className="px-5 py-3 border-b border-[#eaddd7] flex items-center gap-2 bg-[#f4efeb]">
                            <Icon name="psychology" className="text-primary text-[18px] filled" />
                            <span className="text-[10px] font-bold font-sans uppercase tracking-wider text-primary">PaperViz AI</span>
                        </div>
                        <div className="p-6">
                            <p className="text-base text-gray-800 leading-7 font-display mb-4">
                                作者提出了 <strong>Transformer</strong>，这是一种完全摒弃了递归（Recurrence），转而完全依赖注意力机制（Attention Mechanism）来绘制输入和输出之间全局依赖关系的模型架构。
                            </p>
                            <p className="text-base text-gray-800 leading-7 font-display">
                                与按顺序处理数据（限制了并行化）的 RNN 不同，Transformer 使用<em>自注意力（Self-Attention）</em>将单个序列的不同位置联系起来，以计算序列的表示。
                            </p>

                            <div className="mt-6 pt-4 border-t border-dashed border-gray-300">
                                <span className="text-[10px] font-bold font-sans uppercase text-gray-400 mb-2 block tracking-wide">引用来源 (References)</span>
                                <div className="flex gap-3">
                                    <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-md p-1.5 pr-3 cursor-pointer hover:border-primary transition-colors">
                                        <div className="w-6 h-8 bg-gray-100 border border-gray-200 rounded-sm"></div>
                                        <div className="flex flex-col">
                                            <span className="text-xs font-bold text-gray-700 font-sans">Page 2</span>
                                            <span className="text-[9px] text-gray-400 font-sans">Intro...</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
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
                            className="flex-1 bg-transparent border-none focus:ring-0 text-ink placeholder-gray-400 text-sm font-sans px-2"
                            placeholder="向 PaperViz 提问..."
                        />
                        <button className="bg-primary hover:bg-primary-dark text-white rounded-full px-5 py-2 text-sm font-bold transition-colors shadow-sm flex items-center gap-1.5 active:translate-y-px">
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

// --- 4. BilingualPanel (双语透镜) ---
export const BilingualPanel: React.FC<PanelProps> = ({ onMinimize }) => {
    // Mock paragraphs
    const paragraphs = [
        {
            en: "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder.",
            zh: "主流的序列转导模型基于复杂的循环神经网络或卷积神经网络，包含一个编码器和一个解码器。"
        },
        {
            en: "The best performing models also connect the encoder and decoder through an attention mechanism.",
            zh: "性能最好的模型还通过注意力机制连接编码器和解码器。"
        },
        {
            en: "We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.",
            zh: "我们提出了一种新的简单网络架构 Transformer，它完全基于注意力机制，彻底摒弃了循环和卷积。"
        }
    ];

    return (
        <div className="flex flex-col h-full bg-background-light relative">
            <div className="px-8 py-6 flex items-end justify-between z-10 shrink-0 border-b border-dashed border-[#e6e2df] bg-background-light/95 backdrop-blur sticky top-0">
                <div>
                    <h2 className="text-2xl font-bold text-ink flex items-center gap-2 font-display">
                        <Icon name="translate" className="text-primary text-[28px]" />
                        双语透镜
                    </h2>
                    <p className="text-sm text-gray-500 mt-1 font-sans">Real-time translation alignment</p>
                </div>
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
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
                {paragraphs.map((p, idx) => (
                    <div key={idx} className="group hover:bg-white hover:shadow-sm rounded-xl p-4 transition-all border border-transparent hover:border-gray-100">
                        <p className="text-base text-ink font-display leading-relaxed mb-3 text-justify">{p.en}</p>
                        <div className="pl-4 border-l-2 border-primary/20 group-hover:border-primary transition-colors">
                            <p className="text-base text-gray-600 font-wenkai leading-relaxed text-justify">{p.zh}</p>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    )
}

// --- 5. VisionPanel (论文视界) ---
export const VisionPanel: React.FC = () => {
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