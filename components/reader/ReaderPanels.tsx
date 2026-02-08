import React, { useState } from 'react';
import { Icon } from '../Icon';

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

export const StudyAssistantPanel: React.FC = () => {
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
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold shadow-sm transition-colors font-sans ${
                                isDeleteConfirming 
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
                    <div className="flex gap-2">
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

interface Note {
  id: string;
  title: string;
  content: string;
  date: string;
  excerpt: string;
}

const INITIAL_NOTES: Note[] = [
  {
    id: '1',
    title: '笔记：Transformer 架构效率分析',
    content: `
      <p class="text-lg leading-relaxed text-gray-800 font-wenkai mb-6">这里的核心创新是完全移除了递归。通过仅依赖注意力机制，该模型实现了并行化处理。</p>
      <p class="text-lg leading-relaxed text-gray-800 font-wenkai mb-8"><span class="bg-accent/20 px-1 rounded-sm border-b border-accent/40">关于效率的关键点：</span> 训练时间显著减少。</p>
      <div class="bg-white rounded-xl p-5 shadow-sm border border-gray-100 relative overflow-hidden my-8">
         <div class="absolute top-0 left-0 w-1.5 h-full bg-primary/60"></div>
         <div class="flex flex-col gap-3 pl-2">
             <div class="flex items-start gap-3">
                 <span class="material-symbols-outlined text-primary/60 text-[24px] rotate-180">format_quote</span>
                 <p class="text-lg font-display italic text-gray-700 leading-relaxed">"We propose a new simple network architecture, the Transformer, based solely on attention mechanisms..."</p>
             </div>
             <div class="flex items-center justify-between border-t border-gray-100 pt-3 mt-1 pl-9">
                 <div class="flex items-center gap-2 text-xs font-bold text-gray-400 uppercase tracking-wider font-sans">
                     <span class="material-symbols-outlined text-[14px]">picture_as_pdf</span>
                     <span>Page 1 • Abstract</span>
                 </div>
             </div>
         </div>
      </div>
    `,
    date: '10分钟前',
    excerpt: '这里的核心创新是完全移除了递归。通过仅依赖注意力机制，该模型实现了并行化处理...'
  },
  {
    id: '2',
    title: '自注意力机制的数学表达',
    content: '<p class="text-lg leading-relaxed text-gray-800 font-wenkai">Attention(Q, K, V) = softmax(QK^T / sqrt(d_k))V</p><p class="text-lg leading-relaxed text-gray-800 font-wenkai mt-4">缩放点积注意力对于梯度的稳定性至关重要。</p>',
    date: '2小时前',
    excerpt: 'Attention(Q, K, V) = softmax(QK^T / sqrt(d_k))V'
  }
];

export const InspirationNotesPanel: React.FC = () => {
  const [view, setView] = useState<'list' | 'editor'>('list');
  const [notes, setNotes] = useState<Note[]>(INITIAL_NOTES);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);

  // Selection Mode State
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(new Set());
  const [isDeleteConfirming, setIsDeleteConfirming] = useState(false);

  const activeNote = notes.find(n => n.id === activeNoteId);

  const handleCreateNote = () => {
    const newId = Date.now().toString();
    const newNote = {
      id: newId,
      title: '未命名笔记',
      content: '<p class="text-lg leading-relaxed text-gray-800 font-wenkai">点击此处开始记录您的想法...</p>',
      date: '刚刚',
      excerpt: '点击此处开始记录您的想法...'
    };
    setNotes([newNote, ...notes]);
    setActiveNoteId(newId);
    setView('editor');
  };

  const handleOpenNote = (id: string) => {
    setActiveNoteId(id);
    setView('editor');
  };

  const handleUpdateNote = (field: 'title' | 'content', value: string) => {
    setNotes(prev => prev.map(n => n.id === activeNoteId ? { ...n, [field]: value } : n));
  };

  const handleExport = () => {
    if (!activeNote) return;
    const plainContent = activeNote.content.replace(/<[^>]+>/g, '\n').replace(/^\s*[\r\n]/gm, '');
    const textToSave = `标题: ${activeNote.title}\n日期: ${activeNote.date}\n\n${plainContent}`;
    
    const blob = new Blob([textToSave], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeNote.title.replace(/\s+/g, '_')}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Selection Handlers
  const toggleNoteSelection = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const newSet = new Set(selectedNoteIds);
    if (newSet.has(id)) {
        newSet.delete(id);
    } else {
        newSet.add(id);
    }
    setSelectedNoteIds(newSet);
  };

  const handleDeleteSelected = () => {
      if (!isDeleteConfirming) {
          setIsDeleteConfirming(true);
          return;
      }
      setNotes(prev => prev.filter(n => !selectedNoteIds.has(n.id)));
      setIsSelectionMode(false);
      setSelectedNoteIds(new Set());
      setIsDeleteConfirming(false);
  };

  // --- LIST VIEW ---
  if (view === 'list') {
    return (
      <div className="flex flex-col h-full bg-background-light relative">
         <div className="absolute inset-0 pointer-events-none opacity-40" style={{backgroundImage: 'linear-gradient(#e5e7eb 1px, transparent 1px), linear-gradient(90deg, #e5e7eb 1px, transparent 1px)', backgroundSize: '24px 24px'}}></div>
         
         {/* Fixed Header: Background-light consistent */}
         <div className="px-8 py-6 flex items-end justify-between z-10 shrink-0 border-b border-dashed border-[#e6e2df] bg-background-light/95 backdrop-blur sticky top-0">
            <div>
              <h2 className="text-2xl font-bold text-ink flex items-center gap-2 font-display">
                  <Icon name="book_2" className="text-primary text-[28px]" />
                  灵感便笺
              </h2>
              <p className="text-sm text-gray-500 mt-1 font-sans">管理您的阅读笔记</p>
            </div>
            
            {isSelectionMode ? (
                <div className="flex items-center gap-2 animate-fade-in-up">
                    <span className="text-xs font-bold text-gray-500 mr-2 font-sans hidden sm:inline-block">已选 {selectedNoteIds.size} 项</span>
                    <button 
                        onClick={handleDeleteSelected}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold shadow-sm transition-colors font-sans ${
                            isDeleteConfirming 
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
                </div>
            )}
         </div>

         <div className="flex-1 px-8 py-8 overflow-y-auto z-10">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* New Note Card (Quick Action) - Hide when in selection mode */}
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

                {/* Existing Notes */}
                {notes.map(note => (
                    <div 
                        key={note.id}
                        onClick={(e) => isSelectionMode ? toggleNoteSelection(e, note.id) : handleOpenNote(note.id)}
                        className={`aspect-[4/3] bg-white rounded-xl shadow-sm transition-all border p-6 flex flex-col relative overflow-hidden group
                            ${isSelectionMode 
                                ? 'cursor-pointer' 
                                : 'cursor-pointer hover:shadow-md'
                            }
                            ${isSelectionMode && selectedNoteIds.has(note.id) 
                                ? 'border-primary ring-2 ring-primary/20 ring-offset-1 bg-primary/5' 
                                : 'border-gray-200'
                            }
                        `}
                    >
                        {/* Selection Checkbox */}
                        {isSelectionMode && (
                            <div className="absolute top-3 right-3 z-30">
                                <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${selectedNoteIds.has(note.id) ? 'bg-primary border-primary' : 'bg-white border-gray-300'}`}>
                                    {selectedNoteIds.has(note.id) && <Icon name="check" className="text-white text-sm font-bold" />}
                                </div>
                            </div>
                        )}

                        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary/40 to-primary/10"></div>
                        <div className="flex justify-between items-start mb-3">
                           <h3 className="font-display font-bold text-lg text-ink leading-snug line-clamp-2">{note.title}</h3>
                        </div>
                        <p className="text-sm text-gray-500 font-wenkai line-clamp-3 leading-relaxed mb-4 flex-1">
                            {note.excerpt}
                        </p>
                        <div className="flex items-center justify-between pt-4 border-t border-gray-50 mt-auto">
                            <span className="text-xs text-gray-400 font-sans">{note.date}</span>
                            {!isSelectionMode && (
                                <div className="w-6 h-6 rounded-full bg-gray-50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                    <Icon name="arrow_forward" className="text-[14px] text-gray-400" />
                                </div>
                            )}
                        </div>
                    </div>
                ))}
            </div>
         </div>
      </div>
    );
  }

  // --- EDITOR VIEW ---
  return (
    <div className="flex flex-col h-full bg-background-light relative animate-fade-in-up">
       {/* Notebook Grid Background */}
       <div className="absolute inset-0 pointer-events-none opacity-40" 
            style={{backgroundImage: 'linear-gradient(#e5e7eb 1px, transparent 1px), linear-gradient(90deg, #e5e7eb 1px, transparent 1px)', backgroundSize: '24px 24px'}}>
       </div>

       <div className="px-8 py-5 flex items-center justify-between z-10 border-b border-dashed border-[#e6e2df] bg-background-light/95 backdrop-blur sticky top-0">
          <div className="flex items-center gap-4">
            <button 
                onClick={() => setView('list')}
                className="w-8 h-8 rounded-full hover:bg-gray-200/50 flex items-center justify-center transition-colors"
            >
                <Icon name="arrow_back" className="text-gray-600" />
            </button>
            <div>
                 <h2 className="text-xl font-bold text-ink font-display line-clamp-1 max-w-[200px]">
                    {activeNote?.title || '未命名'}
                 </h2>
                 <p className="text-xs text-gray-500 mt-0.5 font-sans">编辑模式</p>
            </div>
          </div>
          <div className="flex gap-2 text-gray-500">
             <button 
                onClick={handleExport}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-xs font-bold shadow-sm hover:bg-gray-50 transition-colors font-sans text-ink"
             >
                 <Icon name="download" className="text-[16px]" /> 导出本地
             </button>
          </div>
       </div>

       {/* Toolbar */}
       <div className="absolute top-20 left-1/2 -translate-x-1/2 z-30 flex gap-1 bg-[#e4d6c6] shadow-lg rounded-lg px-2 py-1.5 border-b-2 border-[#d0c0ad] items-center font-sans">
            <span className="text-xs font-bold px-2 text-ink">正文</span>
            <Icon name="format_bold" className="text-[18px] p-1.5 hover:bg-white/40 rounded cursor-pointer text-ink" />
            <Icon name="format_italic" className="text-[18px] p-1.5 hover:bg-white/40 rounded cursor-pointer text-ink" />
            <div className="w-px h-4 bg-black/10 mx-1"></div>
            <button className="flex items-center gap-1 px-2 py-1 rounded bg-white/60 text-accent font-bold text-xs shadow-sm ring-1 ring-black/5">
                <Icon name="ink_highlighter" className="text-[16px]" /> 高亮
            </button>
       </div>

       <div className="flex-1 px-12 pt-16 pb-24 overflow-y-auto z-10">
          <div className="max-w-2xl mx-auto">
             <input 
                type="text" 
                value={activeNote?.title || ''}
                onChange={(e) => handleUpdateNote('title', e.target.value)}
                className="w-full text-3xl font-display font-bold text-ink mb-8 leading-tight outline-none bg-transparent border-none focus:ring-0 p-0 placeholder-gray-300"
                placeholder="在此输入标题"
             />
             
             {/* Content Area */}
             <div 
                className="outline-none min-h-[500px]"
                contentEditable
                suppressContentEditableWarning
                onInput={(e) => handleUpdateNote('content', e.currentTarget.innerHTML)}
                dangerouslySetInnerHTML={{ __html: activeNote?.content || '' }}
             />
             
             <p className="text-gray-400 italic mt-8 cursor-text font-wenkai select-none">点击上方空白处继续记录...</p>
          </div>
       </div>
    </div>
  );
};

// --- 4. BilingualPanel (双语透镜) ---
export const BilingualPanel: React.FC = () => {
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