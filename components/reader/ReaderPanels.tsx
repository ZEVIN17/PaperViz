import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import {
    translatePaper, getTranslationStatus, cancelTranslation, triggerEtlParsing, getEtlStatus, fetchPaper, getAuthToken, API_BASE
} from '@/lib/api';
import type { TranslationStatus, TranslationMode } from '@/lib/api';
import { isQuotaError, getQuotaTypeFromError } from '@/lib/quotaError';
import { useQuotaModal } from '@/contexts/QuotaModalContext';
import { Icon } from '../Icon';
import PDFViewer from './PDFViewer';
import { MarkdownRenderer } from '../MarkdownRenderer';
// 面板组件通用属性
interface PanelProps {
    onMinimize?: () => void;
    onFullscreen?: () => void;
    isFullscreen?: boolean;
    userId?: string;
}

// --- 1. AI Study Assistant (研读助手) ---

interface ChatSession {
    id: string;
    title: string;
    preview: string;
    date: string;
}

const INITIAL_CHATS: ChatSession[] = [];

const TRANSLATION_QUOTES = [
    "你走过的每一页论文，都在悄悄构建你的学术脉络",
    "别急，你正在一点点靠近你想要的答案",
    "每一个读懂的术语，都是你学术成长的刻度。",
    "先完成再完美，读懂一页，就胜过焦虑一页。",
    "暂时的困惑，是触达新知前的必经微光",
    "翻译在排队，你也可以趁机给大脑放个短假。",
    "你不是孤军奋战，所有科研人都曾与这些文字较劲。",
    "你和论文的相遇，需要一点时间",
    "读不懂不是你的错，是未知本就需要一点时间被看见。",
    "此刻的停滞，是为了下一秒更精准的理解。",
    "科研没有快进键，慢下来，才读得懂时间的重量。",
    "不必追赶别人的节奏，你的进度，就是最好的节奏",
    "翻译在赶路，你只管安心等待",
    "翻译加载中，思绪也可以放个假",
    "等风来，也等翻译，更等自己更进一步！"
];

const TypewriterText: React.FC<{ quotes: string[] }> = ({ quotes }) => {
    const [index, setIndex] = useState(0);
    const [text, setText] = useState('');
    const [opacity, setOpacity] = useState(1);

    useEffect(() => {
        let isCancelled = false;

        const runCycle = async () => {
            while (!isCancelled) {
                const quote = quotes[index];
                setOpacity(1);
                setText('');

                // 1. Typing Phase (4 seconds 打字机效果)
                const stepTime = 4000 / quote.length;
                for (let i = 1; i <= quote.length; i++) {
                    if (isCancelled) return;
                    setText(quote.slice(0, i));
                    await new Promise(r => setTimeout(r, stepTime));
                }

                // 2. Waiting Phase (3 seconds)
                await new Promise(r => setTimeout(r, 3000));
                if (isCancelled) return;

                // 3. Fading Phase (1 second)
                setOpacity(0);
                await new Promise(r => setTimeout(r, 1000));
                if (isCancelled) return;

                // Move to next quote
                setIndex(prev => (prev + 1) % quotes.length);
            }
        };

        runCycle();

        return () => {
            isCancelled = true;
        };
    }, [index, quotes]); // Re-run when index changes is actually not needed if using 'prev' but safe enough. 
    // Actually, to avoid recursion depth or stale closures, a ref or improved effect is better.
    // Let's optimize: The loop in effect depends on 'index' which changes, causing effect re-run.
    // Better: Effect only on mount, using refs for index. BUT React philosophy prefers declarative.
    // Let's stick to a simpler approach: 
    // Effect 1: Handle typing logic when index changes.
    // But we need strict timing.
    // Let's use the async loop inside one effect that depends on nothing (except quotes constant).
    // Using a ref for current index.

    return (
        <p
            className="text-xl text-primary/80 font-handwriting text-center max-w-sm leading-relaxed transition-opacity duration-1000 ease-in-out"
            style={{ opacity }}
        >
            {text}
        </p>
    );
};


export const StudyAssistantPanel: React.FC<PanelProps> = ({ onMinimize, onFullscreen, isFullscreen, userId }) => {
    const { paperId } = useParams<{ paperId: string }>();
    const [view, setView] = useState<'list' | 'chat'>('list');
    const [chats, setChats] = useState<ChatSession[]>([]);
    const [activeChatId, setActiveChatId] = useState<string | null>(null);
    const [isChatsLoading, setIsChatsLoading] = useState(false);

    // AI ETL State
    const [parseStatus, setParseStatus] = useState<string>('unparsed');
    const [parseProgress, setParseProgress] = useState(0);
    const [isParsing, setIsParsing] = useState(false);
    const [isInitialLoad, setIsInitialLoad] = useState(true);
    const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const stopPolling = useCallback(() => {
        if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
        }
    }, []);

    const startPollingPaperStatus = useCallback(() => {
        stopPolling();
        pollTimerRef.current = setInterval(async () => {
            if (!paperId) return;
            try {
                const res = await fetchPaper(paperId);
                const status = res.paper.parse_status || 'unparsed';
                setParseStatus(status);
                setParseProgress(res.paper.parse_progress || 0);
                if (['parsed', 'failed', 'low_quality'].includes(status)) {
                    setIsParsing(false);
                    stopPolling();
                }
            } catch (e) { }
        }, 3000);
    }, [paperId, stopPolling]);

    useEffect(() => {
        if (!paperId) return;
        fetchPaper(paperId).then(res => {
            const status = res.paper.parse_status || 'unparsed';
            setParseStatus(status);
            setParseProgress(res.paper.parse_progress || 0);
            if (status === 'parsing') {
                setIsParsing(true);
                startPollingPaperStatus();
            }
        }).catch(err => {
            console.error('Fetch paper parse status failed', err);
        }).finally(() => {
            setIsInitialLoad(false);
        });
        return () => stopPolling();
    }, [paperId, startPollingPaperStatus, stopPolling]);

    const handleStartAnalysis = async () => {
        if (!paperId || !userId) {
            alert("缺少必要参数 (paperId 或 userId)");
            return;
        }
        try {
            setIsParsing(true);
            setParseStatus('parsing');
            const res = await triggerEtlParsing({ paperId, userId });

            stopPolling();
            pollTimerRef.current = setInterval(async () => {
                try {
                    const statusRes = await getEtlStatus(res.task_id);
                    let s = statusRes.status;
                    // 对齐 Celery 状态和前端 UI 的 'parsing' 状态
                    if (s === 'running' || s === 'queued' || s === 'pending') {
                        s = 'parsing';
                    } else if (s === 'succeeded') {
                        s = 'parsed';
                    }
                    setParseStatus(s);
                    setParseProgress(statusRes.progress);
                    if (s === 'parsed' || s === 'failed') {
                        setIsParsing(false);
                        stopPolling();
                    }
                } catch (e) { }
            }, 3000);
        } catch (err: any) {
            console.error('Trigger ETL error', err);
            setIsParsing(false);
            setParseStatus('failed');
            alert('启动深度解析失败: ' + err.message);
        }
    };

    // Chat State
    const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant', content: string, mode?: string, thinking?: string }>>([]);
    const [inputValue, setInputValue] = useState('');
    const [isChatLoading, setIsChatLoading] = useState(false);
    const messagesEndRef = React.useRef<HTMLDivElement>(null);
    // Fast/Think Mode State
    const [chatMode, setChatMode] = useState<'fast' | 'thinking'>('fast');
    const [isModeMenuOpen, setIsModeMenuOpen] = useState(false);
    const modeMenuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (modeMenuRef.current && !modeMenuRef.current.contains(event.target as Node)) {
                setIsModeMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Default Greeting
    useEffect(() => {
        if (view === 'chat' && messages.length === 0 && parseStatus === 'parsed') {
            setMessages([{ role: 'assistant', content: '您好！我是您的 AI 研读助手。该论文已成功建立多模态学术索引，关于这篇论文，您有什么想问的吗？' }]);
            // 默认问候消息设置后，滚动到底部
            setTimeout(() => scrollToBottom(), 100);
        }
    }, [view, parseStatus]);

    // Scroll to bottom logic - 优化版本：流式输出时自动滚动，用户可自由滑动查看历史
    const messagesContainerRef = React.useRef<HTMLDivElement>(null);
    const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isUserScrollingRef = useRef(false); // 检测用户是否正在手动滚动

    // 防抖滚动函数 - 避免流式输出高频chunk更新导致的性能损耗
    const debouncedScrollToBottom = useCallback(() => {
        if (scrollTimeoutRef.current) {
            clearTimeout(scrollTimeoutRef.current);
        }
        scrollTimeoutRef.current = setTimeout(() => {
            const container = messagesContainerRef.current;
            if (!container) return;

            // 只有在AI正在流式输出时才自动滚动
            // 如果用户正在手动滚动，不打断用户操作
            if (isChatLoading && !isUserScrollingRef.current) {
                container.scrollTo({
                    top: container.scrollHeight,
                    behavior: 'smooth'
                });
            }
        }, 100);
    }, [isChatLoading]);

    // 强制滚动到底部（用于用户发送消息后）
    const scrollToBottom = useCallback(() => {
        const container = messagesContainerRef.current;
        if (!container) return;
        container.scrollTo({
            top: container.scrollHeight,
            behavior: 'smooth'
        });
    }, []);

    // 处理容器滚动事件 - 检测用户手动滚动状态
    // 注意：这个函数只用于设置ref状态，不阻止任何滚动行为
    const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
        const target = e.target as HTMLDivElement;
        const { scrollHeight, scrollTop, clientHeight } = target;
        const distanceToBottom = scrollHeight - scrollTop - clientHeight;

        // 检测用户是否手动向上滚动查看历史消息
        // 超过20px阈值认为用户在手动滚动
        isUserScrollingRef.current = distanceToBottom > 20;
    };

    // 监听消息变化，在AI流式输出时自动滚动
    useEffect(() => {
        if (view !== 'chat') return;

        // AI流式输出过程中，每个chunk更新后触发滚动
        if (isChatLoading) {
            debouncedScrollToBottom();
        }
        // 流式输出结束后，不再强制滚动，让用户可以自由查看
    }, [messages, view, isChatLoading, debouncedScrollToBottom]);

    // 监听AI流式输出状态变化，流式输出完成后校正一次位置（仅当用户在底部时）
    useEffect(() => {
        if (view === 'chat' && !isChatLoading && messages.length > 0) {
            const container = messagesContainerRef.current;
            if (container) {
                const { scrollHeight, scrollTop, clientHeight } = container;
                const distanceToBottom = scrollHeight - scrollTop - clientHeight;

                // 仅当用户已经在底部附近时才滚动，否则保持当前位置让用户查看历史
                if (distanceToBottom <= 50) {
                    setTimeout(() => {
                        scrollToBottom();
                    }, 100);
                }
            }
        }
    }, [isChatLoading, view, messages.length, scrollToBottom]);

    // 监听窗口resize事件，视口高度变化时自动校正容器高度（兼容移动端键盘弹出/收起）
    useEffect(() => {
        const handleViewportChange = () => {
            const container = messagesContainerRef.current;
            if (container) {
                requestAnimationFrame(() => {
                    // 如果用户不在手动滚动状态，则校正滚动位置
                    if (!isUserScrollingRef.current) {
                        scrollToBottom();
                    }
                });
            }
        };

        // 监听window resize
        window.addEventListener('resize', handleViewportChange);

        // 监听visualViewport变化（移动端键盘弹出时触发）
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', handleViewportChange);
        }

        return () => {
            window.removeEventListener('resize', handleViewportChange);
            if (window.visualViewport) {
                window.visualViewport.removeEventListener('resize', handleViewportChange);
            }
        };
    }, [scrollToBottom]);

    // 监听消息容器内图片/公式等异步内容加载完成，触发滚动校正
    // 避免异步内容加载完成后高度突变导致的滚动错位
    useEffect(() => {
        if (view !== 'chat') return;

        const container = messagesContainerRef.current;
        if (!container) return;

        // 使用 MutationObserver 监听子元素变化
        const observer = new MutationObserver((mutations) => {
            // 检测是否有图片或内容加载完成
            let shouldScroll = false;
            for (const mutation of mutations) {
                if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
                    shouldScroll = true;
                    break;
                }
                if (mutation.type === 'attributes' && mutation.attributeName === 'src') {
                    shouldScroll = true;
                    break;
                }
            }

            if (shouldScroll && !isUserScrollingRef.current) {
                // 延迟执行确保DOM完全渲染
                setTimeout(() => {
                    if (!isUserScrollingRef.current) {
                        scrollToBottom();
                    }
                }, 100);
            }
        });

        observer.observe(container, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['src', 'loaded']
        });

        return () => observer.disconnect();
    }, [view, isChatLoading, scrollToBottom]);

    // 清理timeout引用
    useEffect(() => {
        return () => {
            if (scrollTimeoutRef.current) {
                clearTimeout(scrollTimeoutRef.current);
            }
        };
    }, []);

    // Selection Mode State
    const [isSelectionMode, setIsSelectionMode] = useState(false);
    const [selectedChatIds, setSelectedChatIds] = useState<Set<string>>(new Set());
    const [isDeleteConfirming, setIsDeleteConfirming] = useState(false);

    // Fetch Chats when panel opens
    useEffect(() => {
        if (!paperId) return;
        const fetchChats = async () => {
            setIsChatsLoading(true);
            try {
                const token = await getAuthToken();
                const headers: Record<string, string> = { 'x-user-id': userId || '' };
                if (token) headers['Authorization'] = `Bearer ${token}`;

                const res = await fetch(`${API_BASE}/api/ai-chat-sessions?paperId=${paperId}`, {
                    headers
                });
                if (res.ok) {
                    const data = await res.json();
                    setChats(data.sessions || []);
                }
            } catch (err) {
                console.error('Failed to fetch sessions:', err);
            } finally {
                setIsChatsLoading(false);
            }
        };
        fetchChats();
    }, [paperId, userId]);

    // Handlers
    const handleCreateChat = () => {
        setActiveChatId(null); // Used to signify a new chat is about to be created
        setMessages([]);
        isUserScrollingRef.current = false; // 重置滚动状态
        setView('chat');
    };

    const handleOpenChat = async (id: string) => {
        setActiveChatId(id);
        setView('chat');
        setIsChatLoading(true);
        // 重置用户滚动状态，确保加载历史消息后自动滚动到底部
        isUserScrollingRef.current = false;
        // Fetch historical messages
        try {
            const token = await getAuthToken();
            const headers: Record<string, string> = { 'x-user-id': userId || '' };
            if (token) headers['Authorization'] = `Bearer ${token}`;

            const res = await fetch(`${API_BASE}/api/ai-chat-sessions/${id}/messages`, {
                headers
            });
            if (res.ok) {
                const data = await res.json();
                const loadedMsgs = (data.messages || []).map((m: any) => ({
                    role: m.role,
                    content: m.content
                }));
                // If loaded messages exist, replace default greeting
                if (loadedMsgs.length > 0) {
                    setMessages(loadedMsgs);
                    // 加载历史消息后滚动到底部
                    setTimeout(() => scrollToBottom(), 100);
                }
            }
        } catch (err) {
            console.error('Failed to load messages', err);
        } finally {
            setIsChatLoading(false);
        }
    };

    const toggleChatSelection = (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        const newSet = new Set(selectedChatIds);
        if (newSet.has(id)) newSet.delete(id);
        else newSet.add(id);
        setSelectedChatIds(newSet);
    };

    const handleDeleteSelected = async () => {
        if (!isDeleteConfirming) {
            setIsDeleteConfirming(true);
            return;
        }
        const idsToDelete = Array.from(selectedChatIds);
        try {
            const token = await getAuthToken();
            const headers: Record<string, string> = { 'Content-Type': 'application/json', 'x-user-id': userId || '' };
            if (token) headers['Authorization'] = `Bearer ${token}`;

            const res = await fetch(`${API_BASE}/api/ai-chat-sessions`, {
                method: 'DELETE',
                headers,
                body: JSON.stringify({ sessionIds: idsToDelete })
            });
            if (res.ok) {
                setChats(prev => prev.filter(c => !selectedChatIds.has(c.id)));
                setIsSelectionMode(false);
                setSelectedChatIds(new Set());
                setIsDeleteConfirming(false);
                if (activeChatId && selectedChatIds.has(activeChatId)) {
                    setActiveChatId(null);
                    setView('list');
                }
            }
        } catch (e) {
            alert('删除会话失败');
        }
    };

    const handleSend = async (overrideQuery?: string, forceThinking?: boolean) => {
        const queryText = overrideQuery || inputValue.trim();
        if (!queryText || !paperId || isChatLoading) return;

        // 如果不是 forceThinking 重新生成，才添加用户消息
        if (!forceThinking) {
            const userMsg = { role: 'user' as const, content: queryText };
            setMessages(prev => [...prev, userMsg]);
            // 用户发送新消息后，立即触发滚动到底部
            // 使用 setTimeout 确保 DOM 已渲染
            setTimeout(() => scrollToBottom(), 0);
        }
        setInputValue('');
        setIsChatLoading(true);

        try {
            let currentSessionId = activeChatId;

            const token = await getAuthToken();
            const headers: Record<string, string> = { 'Content-Type': 'application/json', 'x-user-id': userId || '' };
            if (token) headers['Authorization'] = `Bearer ${token}`;

            // 如果当前无 sessionId，则调用创建接口
            if (!currentSessionId) {
                const res = await fetch(`${API_BASE}/api/ai-chat-sessions`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ paperId, initialQuery: queryText })
                });
                if (res.ok) {
                    const data = await res.json();
                    if (data.session) {
                        currentSessionId = data.session.id;
                        setActiveChatId(currentSessionId);
                        setChats(prev => [data.session, ...prev]);
                    }
                }
            }

            // 获取历史消息，排除最后一条 assistant 消息（如果是重新生成）
            const history = messages
                .filter(m => !(forceThinking && m.role === 'assistant' && m === messages[messages.length - 1]))
                .map(m => ({ role: m.role, content: m.content }));

            const response = await fetch(`${API_BASE}/api/ai-assistant`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    question: queryText,
                    paperId,
                    history,
                    sessionId: currentSessionId,
                    chatMode: forceThinking ? 'thinking' : chatMode
                })
            });

            // 检查是否是错误响应
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                // 如果是额度不足错误，显示友好提示并弹出升级弹窗
                if (response.status === 402 || errorData.code === 'MODEL_NOT_ALLOWED' || errorData.code?.startsWith('OVER_QUOTA')) {
                    const errorMessage = errorData.message || '您的AI对话额度已使用完毕，详情请前往用户设置 → 订阅管理页面查询。';
                    setMessages(prev => [...prev, { role: 'assistant', content: errorMessage }]);
                    // 显示额度不足弹窗
                    showQuotaExhausted('chat', errorMessage);
                    setIsChatLoading(false);
                    return;
                }
                throw new Error(errorData.message || 'Chat failed');
            }

            if (!response.body) throw new Error('Chat failed');

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let assistantMsg = { role: 'assistant' as const, content: '', mode: forceThinking ? 'thinking' : chatMode, thinking: '' };
            let metadataReceived = false;

            // 如果是 forceThinking 重新生成，移除最后一条 assistant 消息，用新的替代
            if (forceThinking) {
                setMessages(prev => {
                    const newMsgs = [...prev];
                    // 只移除最后一条 assistant 消息
                    for (let i = newMsgs.length - 1; i >= 0; i--) {
                        if (newMsgs[i].role === 'assistant') {
                            newMsgs.splice(i, 1);
                            break;
                        }
                    }
                    return [...newMsgs, assistantMsg];
                });
            } else {
                // 添加初始空 assistant 消息
                setMessages(prev => [...prev, assistantMsg]);
            }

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
                            const parsed = JSON.parse(data.trim());

                            // 检查是否为元数据事件
                            if (parsed.__metadata) {
                                metadataReceived = true;
                                assistantMsg = {
                                    ...assistantMsg,
                                    mode: parsed.mode || (forceThinking ? 'thinking' : chatMode)
                                };
                                setMessages(prev => {
                                    const newMsgs = [...prev];
                                    newMsgs[newMsgs.length - 1] = assistantMsg;
                                    return newMsgs;
                                });
                                continue;
                            }

                            // 检查是否为思考过程事件
                            if (parsed.thinking) {
                                assistantMsg = { ...assistantMsg, thinking: (assistantMsg.thinking || '') + parsed.thinking };
                                setMessages(prev => {
                                    const newMsgs = [...prev];
                                    newMsgs[newMsgs.length - 1] = assistantMsg;
                                    return newMsgs;
                                });
                                continue;
                            }

                            const contentChunk = parsed.choices?.[0]?.delta?.content || parsed.content || '';
                            if (contentChunk) {
                                assistantMsg = { ...assistantMsg, content: assistantMsg.content + contentChunk };
                                setMessages(prev => {
                                    const newMsgs = [...prev];
                                    newMsgs[newMsgs.length - 1] = assistantMsg;
                                    return newMsgs;
                                });
                            }
                        } catch (e) {
                            // 忽略不完整的 JSON 解析错误
                        }
                    }
                }
            }

            // 刷新会话列表预览
            if (currentSessionId && queryText) {
                setChats(prev => prev.map(c => c.id === currentSessionId ? { ...c, preview: queryText.substring(0, 50) + '...' } : c));
            }

        } catch (err) {
            console.error(err);
            setMessages(prev => [...prev, { role: 'assistant', content: '抱歉，遇到了一些问题，请稍后再试。' }]);
        } finally {
            setIsChatLoading(false);
        }
    };

    // --- ETL / Pre-check View ---
    const isUnparsedState = ['unparsed', 'parsing', 'failed', 'queued', 'running', 'pending', 'started'].includes(parseStatus);
    if (isUnparsedState) {
        if (isInitialLoad && parseStatus === 'unparsed') {
            return (
                <div className="flex flex-col h-full bg-background-light items-center justify-center">
                    <Icon name="sync" className="animate-spin text-primary text-2xl opacity-50" />
                </div>
            );
        }

        const isCurrentlyParsing = ['parsing', 'queued', 'running', 'pending', 'started'].includes(parseStatus) || isParsing;
        return (
            <div className="flex flex-col h-full bg-background-light relative items-center justify-center p-8 text-center animate-fade-in-up">
                <div className="bg-white rounded-2xl shadow-xl border border-primary/10 max-w-md w-full overflow-hidden">
                    <div className="p-8">
                        <div className="w-20 h-20 rounded-full mx-auto mb-5 border-4 flex items-center justify-center relative overflow-hidden bg-primary/5 border-primary/20">
                            {isCurrentlyParsing && (
                                <div className="absolute inset-0 border-t-4 border-primary rounded-full animate-spin" style={{ animationDuration: '2s' }}></div>
                            )}
                            <Icon name="psychology" className={`text-4xl text-primary ${isCurrentlyParsing ? 'animate-pulse' : ''}`} />
                        </div>
                        <h3 className="text-2xl font-bold text-ink font-display mb-3">AI 深度研读模式</h3>
                        <p className="text-gray-500 font-sans text-[13px] leading-relaxed mb-8">
                            首次对话前，PaperViz 将使用多模态大模型为您抽取原文献结构、视觉图像与公式等内容，以提供最高精度的深层科研问答。<br />
                            <span className="text-gray-400 mt-2 block">(解析耗时视论文长短，约 30~90 秒)</span>
                        </p>

                        {!isCurrentlyParsing ? (
                            <button
                                onClick={handleStartAnalysis}
                                className="w-full py-3 rounded-full bg-primary text-white text-sm font-bold shadow-tactile hover:bg-primary-dark transition-all active:translate-y-px font-sans flex items-center justify-center gap-2"
                            >
                                {parseStatus === 'failed' ? '重新构建学术索引' : '立即构建学术索引'}
                            </button>
                        ) : (
                            <div className="flex flex-col gap-3">
                                <div className="w-full bg-gray-100 h-2 rounded-full overflow-hidden">
                                    <div
                                        className="bg-primary h-full transition-all duration-300 ease-in-out"
                                        style={{ width: `${parseProgress}%` }}
                                    />
                                </div>
                                <div className="flex justify-between text-xs text-gray-500 font-bold font-sans">
                                    <span>解析进度</span>
                                    <span className="text-primary">{parseProgress}%</span>
                                </div>
                            </div>
                        )}

                        {parseStatus === 'failed' && (
                            <div className="mt-4 text-xs font-bold text-red-500 bg-red-50 p-2 rounded">
                                构建失败，请稍后重试。支持回落标准解答。
                            </div>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    // --- LIST VIEW ---
    if (view === 'list') {
        return (
            <div className="flex flex-col h-full min-h-0 bg-background-light">
                <div className="flex h-14 min-h-[56px] shrink-0 items-center justify-between border-b border-dashed border-[#e6e2df] bg-background-light/95 px-6 backdrop-blur z-10">
                    <div>
                        <h2 className="text-2xl font-bold text-ink flex items-center gap-2 font-display">
                            <Icon name="psychology" className="text-primary text-[28px] filled" />
                            AI 研读助手
                        </h2>
                        {/* <p className="text-sm text-gray-500 mt-1 font-sans">Context-aware research companion</p> */}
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

                <div className="flex-1 px-6 py-4 overflow-y-auto min-h-0">
                    <div className="grid grid-cols-1 gap-3">
                        {/* New Chat Quick Access */}
                        {!isSelectionMode && (
                            <div
                                onClick={handleCreateChat}
                                className="p-3 border-2 border-dashed border-gray-300 rounded-xl flex items-center justify-center gap-2 cursor-pointer hover:bg-white/50 hover:border-primary/50 transition-all group min-h-[60px]"
                            >
                                <div className="w-7 h-7 rounded-full bg-gray-100 flex items-center justify-center group-hover:bg-primary/10 transition-colors">
                                    <Icon name="add" className="text-gray-400 group-hover:text-primary text-lg" />
                                </div>
                                <span className="text-sm font-bold text-gray-400 font-sans group-hover:text-primary">开启新话题</span>
                            </div>
                        )}

                        {isChatsLoading ? (
                            <div className="flex justify-center p-8">
                                <Icon name="sync" className="animate-spin text-primary text-2xl" />
                            </div>
                        ) : chats.map(chat => (
                            <div
                                key={chat.id}
                                onClick={(e) => isSelectionMode ? toggleChatSelection(e, chat.id) : handleOpenChat(chat.id)}
                                className={`bg-white rounded-xl shadow-sm transition-all border p-4 flex flex-col relative overflow-hidden group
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
                {/* 底部免责声明 */}
                <div className="shrink-0 py-3 text-center bg-background-light z-20 relative">
                    <span className="text-[11px] text-gray-400 font-sans">
                        本功能区内容均由 AI 生成，仅供学术参考阅读，不构成实质性学术指导依据。
                    </span>
                </div>
            </div>
        );
    }

    // --- CHAT VIEW ---
    // 重构：双容器固定布局 - 上方消息列表可独立滚动，下方输入框永久固定在视口底部
    return (
        <div className="flex flex-col h-full min-h-0 animate-fade-in-up">
            {/* 顶部标题栏 - 固定高度不压缩 */}
            <div className="flex h-14 min-h-[56px] shrink-0 items-center justify-between border-b border-dashed border-[#e6e2df] bg-background-light/95 px-6 backdrop-blur z-10">
                <div className="flex items-center gap-4">
                    <button
                        onClick={() => setView('list')}
                        className="w-10 h-10 rounded-full hover:bg-gray-200/50 flex items-center justify-center transition-colors"
                    >
                        <Icon name="arrow_back" className="text-gray-600 text-[20px]" />
                    </button>
                    <div>
                        <h2 className="text-xl font-bold text-ink flex items-center gap-2 font-display">
                            {chats.find(c => c.id === activeChatId)?.title || 'AI 研读助手'}
                        </h2>
                        {/* <p className="text-xs text-gray-500 font-sans">Power by PaperViz AI</p> */}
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

            {/* 消息列表容器 - 独立滚动区域，flex: 1 占据剩余空间 */}
            <div
                ref={messagesContainerRef}
                className="flex-1 overflow-y-auto px-6 py-4 flex flex-col gap-4 scroll-smooth min-h-0"
                onScroll={handleScroll}
            >
                {messages.map((msg, idx) => (
                    <div key={idx} className={`${msg.role === 'user' ? 'max-w-[85%] 2xl:max-w-[80%] self-end' : 'w-[90%] 2xl:w-[85%] self-start'}`}>
                        {msg.role === 'user' ? (
                            <div className="bg-white rounded-2xl rounded-tr-sm p-3 shadow-sm border border-gray-200 relative">
                                <p className="text-sm md:text-base text-gray-800 leading-relaxed font-sans">{msg.content}</p>
                                <div className="absolute -right-2 -top-2 w-6 h-6 rounded-full bg-gray-100 flex items-center justify-center border border-white shadow-sm">
                                    <Icon name="person" className="text-[14px] text-gray-500" />
                                </div>
                            </div>
                        ) : (
                            <div className="bg-[#FAF8F5] rounded-xl shadow-sm border border-[#e6e2df] overflow-hidden">
                                <div className="px-4 py-2 border-b border-[#eaddd7] flex items-center gap-2 bg-[#f4efeb]">
                                    <Icon name="psychology" className="text-primary text-[16px] filled" />
                                    <span className="text-[10px] font-bold font-sans uppercase tracking-wider text-primary">PaperViz AI</span>
                                    {/* 模式标记 - 简化显示 */}
                                    {msg.mode && (
                                        <span className={`ml-auto text-[10px] font-bold font-sans px-2 py-0.5 rounded-full bg-[#a0522d]/10 text-[#a0522d]`}>
                                            {msg.mode === 'thinking' ? '深度思考' : '快速'}
                                        </span>
                                    )}
                                </div>
                                <div className="p-4">
                                    {/* 思考过程展示 - Gemini 风格 */}
                                    {msg.thinking && (
                                        <div className="mb-4">
                                            <details key={isChatLoading && idx === messages.length - 1 && !msg.content ? 'loading' : 'done'} className="group [&_summary::-webkit-details-marker]:hidden" open={isChatLoading && idx === messages.length - 1 && !msg.content}>
                                                <summary className="flex items-center gap-2 px-3 py-2 cursor-pointer text-[13px] font-bold text-[#a0522d]/80 hover:bg-[#a0522d]/5 rounded-lg transition-colors w-fit select-none">
                                                    <Icon name="psychology" className="text-sm" />
                                                    <span>{isChatLoading && idx === messages.length - 1 && !msg.content ? '正在深度思考...' : '已完成思考'}</span>
                                                    <Icon name="expand_more" className="text-sm transition-transform group-open:rotate-180" />
                                                </summary>
                                                <div className="mt-2 px-4 py-3 text-xs text-gray-500 font-mono whitespace-pre-wrap bg-gray-50 rounded-lg border border-gray-100 max-h-60 overflow-y-auto">
                                                    {msg.thinking}
                                                </div>
                                            </details>
                                        </div>
                                    )}
                                    <MarkdownRenderer content={msg.content} className="text-base text-gray-800 leading-7 font-display" />
                                </div>
                                {/* 「用深度思考再次生成」按钮：仅当该回复使用 fast 模式且非加载中时显示 */}
                                {msg.mode === 'fast' && !isChatLoading && msg.content && (
                                    <div className="px-4 py-2 border-t border-[#eaddd7] bg-[#f4efeb]/50">
                                        <button
                                            onClick={() => {
                                                // 找到该 assistant 消息之前最近的 user 消息
                                                let userQuery = '';
                                                for (let i = idx - 1; i >= 0; i--) {
                                                    if (messages[i].role === 'user') {
                                                        userQuery = messages[i].content;
                                                        break;
                                                    }
                                                }
                                                if (userQuery) {
                                                    handleSend(userQuery, true);
                                                }
                                            }}
                                            className="flex items-center gap-1.5 text-[11px] font-bold text-[#a0522d]/80 hover:text-[#a0522d] hover:bg-[#a0522d]/10 px-3 py-1.5 rounded-lg transition-all"
                                        >
                                            <Icon name="psychology" className="text-[14px]" />
                                            用深度思考再次生成
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                ))}
                {/* The loading status has been removed from UI entirely as requested */}
                <div ref={messagesEndRef} />
            </div>

            {/* 输入框容器 - 固定在视口底部，flex-shrink: 0 禁止被压缩 */}
            <div className="flex-shrink-0 px-6 pb-4 pt-3 bg-background-light z-20 border-t border-dashed border-[#e6e2df]">
                <div className="w-full max-w-4xl mx-auto">
                    <div className="bg-white rounded-full shadow-[0_2px_12px_rgba(0,0,0,0.08)] border border-[#a0522d]/10 px-3 py-2 flex items-center gap-3 w-full transition-all focus-within:shadow-[0_4px_20px_rgba(160,82,45,0.15)] focus-within:border-[#a0522d]/30">
                        {/* 模式选择 - Gemini 风格 */}
                        <div className="relative" ref={modeMenuRef}>
                            <button
                                onClick={() => setIsModeMenuOpen(!isModeMenuOpen)}
                                disabled={isChatLoading}
                                className={`flex items-center justify-between min-w-[80px] gap-1.5 px-4 py-1.5 rounded-full text-sm font-bold transition-all focus:outline-none disabled:opacity-50 text-[#a0522d] hover:bg-[#a0522d]/5`}
                                title="切换模型模式"
                            >
                                <span>{chatMode === 'fast' ? '快速' : '思考'}</span>
                                <Icon name={isModeMenuOpen ? "expand_less" : "expand_more"} className="text-[16px]" />
                            </button>

                            {/* 下拉菜单 */}
                            {isModeMenuOpen && (
                                <div className="absolute bottom-full left-0 mb-4 w-64 bg-white rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.12)] border border-gray-100 overflow-hidden z-50 py-2 animate-fade-in-up">
                                    <button
                                        onClick={() => { setChatMode('fast'); setIsModeMenuOpen(false); }}
                                        className="w-full text-left px-5 py-3 hover:bg-gray-50 flex items-start gap-3 transition-colors group"
                                    >
                                        <div className="flex-1">
                                            <div className="font-bold text-sm text-ink mb-1">快速</div>
                                            <div className="text-[13px] text-gray-500 font-sans">快速提供简明扼要的回答</div>
                                        </div>
                                        {chatMode === 'fast' && (
                                            <div className="w-5 h-5 rounded-full bg-[#a0522d]/10 flex items-center justify-center shrink-0">
                                                <Icon name="check" className="text-[14px] text-[#a0522d]" />
                                            </div>
                                        )}
                                    </button>
                                    <button
                                        onClick={() => { setChatMode('thinking'); setIsModeMenuOpen(false); }}
                                        className="w-full text-left px-5 py-3 hover:bg-gray-50 flex items-start gap-3 transition-colors group"
                                    >
                                        <div className="flex-1">
                                            <div className="font-bold text-sm text-ink mb-1">思考</div>
                                            <div className="text-[13px] text-gray-500 font-sans">解决复杂的学术问题</div>
                                        </div>
                                        {chatMode === 'thinking' && (
                                            <div className="w-5 h-5 rounded-full bg-[#a0522d]/10 flex items-center justify-center shrink-0">
                                                <Icon name="check" className="text-[14px] text-[#a0522d]" />
                                            </div>
                                        )}
                                    </button>
                                </div>
                            )}
                        </div>

                        <div className="w-px h-6 bg-gray-200"></div>
                        <input
                            type="text"
                            value={inputValue}
                            onChange={(e) => setInputValue(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                            className="flex-1 bg-transparent border-none focus:ring-0 text-ink placeholder-gray-400 text-[15px] font-sans h-10"
                            placeholder="向 PaperViz 提问..."
                            disabled={isChatLoading}
                        />
                        <button
                            onClick={() => handleSend()}
                            disabled={!inputValue.trim() || isChatLoading}
                            className={`bg-[#a0522d] hover:bg-[#8b4513] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-full w-10 h-10 transition-colors shadow-sm flex items-center justify-center shrink-0 active:translate-y-px`}
                        >
                            <Icon name="arrow_upward" className="text-[20px]" />
                        </button>
                    </div>
                    {/* 底部免责声明 */}
                    <div className="mt-2 text-center">
                        <span className="text-[11px] text-gray-400 font-sans">
                            本功能区内容均由 AI 生成，仅供学术参考阅读，不构成实质性学术指导依据。
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
};

// --- 2. Inspiration Notes (灵感便笺) ---
// 已拆分为独立组件文件
export { InspirationNotesPanel } from './InspirationNotesPanel';

// --- 4. BilingualPanel (全文翻译 — pdf2zh，仅提供翻译为中文) ---

interface BilingualPanelProps extends PanelProps {
    onPageChange?: (pageNumber: number) => void;
    syncedPage?: number;
    userId?: string;
    paperData?: {
        translated_pdf_url?: string | null;
        immersive_pdf_url?: string | null;
        translate_status?: string;
    };
}


export const BilingualPanel: React.FC<BilingualPanelProps> = ({ onMinimize, onFullscreen, isFullscreen, onPageChange, syncedPage, userId, paperData }) => {
    const { paperId } = useParams<{ paperId: string }>();
    const { showQuotaExhausted } = useQuotaModal();
    const [status, setStatus] = useState<TranslationStatus>('not_found');
    const [progressPercent, setProgressPercent] = useState(0);
    const [progressCurrent, setProgressCurrent] = useState(0);
    const [progressTotal, setProgressTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [retryCount, setRetryCount] = useState(0);
    const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    // PDF 查看器状态（用于顶栏页码展示与同步）
    const [numPages, setNumPages] = useState(0);
    const [currentPage, setCurrentPage] = useState(1);
    const [scale, setScale] = useState(1.0); // Lifted and restored Zoom State

    const isTranslatingRef = useRef(false);
    const [isCancelling, setIsCancelling] = useState(false);
    const [translatedPdfUrl, setTranslatedPdfUrl] = useState('');

    // 从 paperData 初始化翻译 PDF URL，避免等待 API 轮询
    useEffect(() => {
        if (paperData?.translated_pdf_url) {
            setTranslatedPdfUrl(paperData.translated_pdf_url);
        } else if (paperData?.immersive_pdf_url) {
            setTranslatedPdfUrl(paperData.immersive_pdf_url);
        }
    }, [paperData]);

    // Quote rotation logic moved to TypewriterText component

    // Zoom Handlers
    const handleZoomIn = () => setScale(prev => Math.min(prev + 0.1, 3.0));
    const handleZoomOut = () => setScale(prev => Math.max(prev - 0.1, 0.5));
    // Page Handlers
    const handlePrevPage = () => {
        if (currentPage > 1) {
            window.dispatchEvent(new CustomEvent('jumpToTranslatedPdfPage', { detail: { page: currentPage - 1 } }));
        }
    };
    const handleNextPage = () => {
        if (currentPage < numPages) {
            window.dispatchEvent(new CustomEvent('jumpToTranslatedPdfPage', { detail: { page: currentPage + 1 } }));
        }
    };


    // Download without Watermark
    const handleDownload = async (e: React.MouseEvent) => {
        if (!translatedPdfUrl) return;
        e.preventDefault(); // Prevent default link behavior

        try {
            // 1. Fetch the PDF
            const response = await fetch(translatedPdfUrl);
            const blob = await response.blob();

            // 2. Create Blob and Download Link
            const url = window.URL.createObjectURL(blob);

            const link = document.createElement('a');
            link.href = url;
            link.download = `Translated_${paperId}.pdf`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.URL.revokeObjectURL(url);
        } catch (err) {
            console.error('Download failed:', err);
            // Fallback to original URL
            window.open(translatedPdfUrl, '_blank');
        }
    };

    const checkStatus = useCallback(async () => {
        if (!paperId) return;
        try {
            const res = await getTranslationStatus(paperId);
            if (res.status === 'not_found' && isTranslatingRef.current) {
                return;
            }
            setStatus(res.status);
            setRetryCount(res.retry_count || 0);

            if (res.progress) {
                setProgressPercent(res.progress.percent || 0);
                setProgressCurrent(res.progress.current_page || 0);
                setProgressTotal(res.progress.total_pages || 0);
            } else {
                setProgressPercent(0);
                setProgressCurrent(res.translated_count || 0);
                setProgressTotal(res.total_paragraphs || 0);
            }

            if (res.status === 'completed') {
                const pdfUrl = res.translated_pdf_url || res.immersive_pdf_url || '';
                if (pdfUrl) setTranslatedPdfUrl(pdfUrl);
                stopPolling();
                isTranslatingRef.current = false;
            } else if (res.status === 'failed' || res.status === 'cancelled') {
                setErrorMsg(res.error_message || '翻译失败');
                stopPolling();
                isTranslatingRef.current = false;
            }
        } catch {
            // 静默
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
        pollTimerRef.current = setInterval(checkStatus, 1000); // 减少轮询间隔到1秒
    }, [checkStatus, stopPolling]);

    useEffect(() => {
        checkStatus();
        return () => stopPolling();
    }, [paperId]);

    const confirmTranslate = async () => {
        if (!paperId) return;

        isTranslatingRef.current = true;
        setStatus('queued');
        setErrorMsg(null);
        setProgressPercent(0);
        setProgressCurrent(0);
        setProgressTotal(0);
        try {
            const res = await translatePaper(paperId, 'mono');

            // 如果返回 402 错误（额度不足），显示友好错误但继续轮询
            // 让轮询继续检查状态，因为可能用户已升级或有其他变化
            if (res.status === 402 || res.code === 'OVER_QUOTA_TRANSLATE_PAPERS' || res.code === 'OVER_QUOTA_TRANSLATE_CONCURRENT') {
                setErrorMsg(res.message || '翻译额度不足');
                // 保持 queued 状态并继续轮询，同时显示错误信息
                setStatus('queued');
                startPolling();
                // 显示额度不足弹窗
                showQuotaExhausted('translate', res.message);
                return;
            }

            setStatus((res.status as TranslationStatus) || 'queued');
            startPolling();
        } catch (err: any) {
            // 检查是否是额度不足错误
            if (isQuotaError(err)) {
                const quotaType = getQuotaTypeFromError(err);
                setErrorMsg(err.message || '翻译额度不足');
                setStatus('queued');
                startPolling();
                // 显示额度不足弹窗
                showQuotaExhausted(quotaType || 'translate', err.message);
                return;
            }

            // 网络错误等也启动轮询，后台可能仍在处理
            console.warn('翻译请求返回错误，启用轮询检查状态:', err.message);
            // 保持 queued 状态但显示错误，让轮询继续检查
            setErrorMsg(err.message || '翻译服务不可用');
            setStatus('queued');
            startPolling();
        }
    };

    const handleCancel = async () => {
        if (!paperId || isCancelling) return;
        setIsCancelling(true);
        try {
            await cancelTranslation(paperId);
            stopPolling();
            isTranslatingRef.current = false;
            setStatus('cancelled');
        } catch { /* ignore */ } finally {
            setIsCancelling(false);
        }
    };

    const handleRetry = () => {
        setErrorMsg(null);
        setTranslatedPdfUrl('');
        confirmTranslate();
    };

    const statusLabel: Record<string, string> = {
        queued: '翻译排队中...',
        downloading: '正在下载论文...',
        translating: '正在进行 AI 翻译...',
        uploading: '正在保存翻译结果...',
    };

    const statusHint: Record<string, string> = {
        queued: '翻译任务已加入队列，即将开始...',
        downloading: '正在准备原始文档...',
        translating: '正在进行深度学术翻译，请稍候...',
        uploading: '翻译完成，正在生成最终文档...',
    };

    const isProcessing = ['queued', 'downloading', 'translating', 'uploading'].includes(status);
    const hasContent = !!translatedPdfUrl;

    // 处理页数变化
    const handleTranslatedPdfNumPagesChange = useCallback((num: number) => {
        setNumPages(num);
    }, []);

    // 处理翻译PDF的页码变化
    const handleTranslatedPdfPageChange = useCallback((page: number) => {
        setCurrentPage(page);
        onPageChange?.(page);
    }, [onPageChange]);

    // 跳转到指定页面（用于与左侧PDF同步）
    useEffect(() => {
        if (syncedPage && syncedPage !== currentPage && syncedPage > 0 && syncedPage <= numPages) {
            window.dispatchEvent(new CustomEvent('jumpToTranslatedPdfPage', { detail: { page: syncedPage } }));
        }
    }, [syncedPage, numPages, currentPage]);

    return (
        <div className="flex flex-col h-full min-w-0 bg-background-light relative">
            {/* 顶栏 - Unified Toolbar Style */}
            <div className="px-6 py-3 flex items-center justify-between z-10 shrink-0 border-b border-gray-200 bg-[#f5f0e6] sticky top-0 h-[72px] shadow-sm">
                <div className="flex items-center gap-4">
                    <h2 className="text-2xl font-bold text-ink flex items-center gap-2 font-display">
                        <Icon name="translate" className="text-primary text-[28px]" />
                        全文翻译
                    </h2>

                    {/* Zoom Controls (Unified Style) */}
                    {status === 'completed' && hasContent && (
                        <div className="flex items-center gap-1 bg-white/50 rounded-lg p-1 border border-gray-200/50 ml-4">
                            <button
                                onClick={handleZoomOut}
                                className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-white hover:shadow-sm disabled:opacity-30 disabled:hover:shadow-none transition-all text-gray-600"
                                title="缩小"
                            >
                                <Icon name="remove" className="text-[16px]" />
                            </button>
                            <span className="text-xs font-bold text-gray-600 font-sans min-w-[40px] text-center select-none">
                                {Math.round(scale * 100)}%
                            </span>
                            <button
                                onClick={handleZoomIn}
                                className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-white hover:shadow-sm disabled:opacity-30 disabled:hover:shadow-none transition-all text-gray-600"
                                title="放大"
                            >
                                <Icon name="add" className="text-[16px]" />
                            </button>
                        </div>
                    )}

                </div>

                <div className="flex items-center gap-3">
                    {/* Action Group: Export PDF + Minimize/Fullscreen */}
                    <div className="flex items-center gap-2">
                        {/* Export PDF - Pill Style */}
                        {status === 'completed' && hasContent && (
                            <button
                                onClick={handleDownload}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#a0522d]/30 text-xs font-bold shadow-sm hover:bg-[#a0522d] hover:text-white transition-all font-sans text-[#a0522d]"
                                title="导出带水印 PDF"
                            >
                                <Icon name="download" className="text-[16px]" /> 导出
                            </button>
                        )}

                        {/* Fullscreen (Expand Left) */}
                        {onFullscreen && (
                            <button
                                onClick={onFullscreen}
                                className="w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-primary transition-all"
                                title="全屏显示"
                            >
                                <Icon name="chevron_left" className="text-[20px]" />
                            </button>
                        )}

                        {/* Minimize (Collapse Right) */}
                        {onMinimize && (
                            <button
                                onClick={onMinimize}
                                className="w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-primary transition-all"
                                title="最小化"
                            >
                                <Icon name="chevron_right" className="text-[20px]" />
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* 内容区 */}
            <div className="flex-1 min-w-0 overflow-hidden flex flex-col">
                {loading ? (
                    <div className="flex justify-center p-8 text-gray-400">
                        <Icon name="sync" className="animate-spin mr-2" /> 检查翻译状态...
                    </div>
                ) : (!isProcessing && status !== 'failed' && !(status === 'completed' && hasContent)) ? (
                    /* ========== 翻译引导卡片 ========== */
                    <div className="flex flex-col items-center justify-center h-full py-12 animate-fade-in-up overflow-auto">
                        <div className="bg-white rounded-2xl shadow-xl border border-primary/10 p-8 max-w-md w-full text-center">
                            <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-5 border border-primary/20">
                                <Icon name="g_translate" className="text-4xl text-primary" />
                            </div>
                            <h3 className="text-xl font-bold text-ink font-display mb-2">全文翻译</h3>
                            <p className="text-gray-500 font-sans text-sm leading-relaxed mb-6">
                                PaperViz将为您翻译为中文，同时完美保留公式和排版。
                            </p>

                            <button
                                onClick={() => confirmTranslate()}
                                className="px-8 py-2.5 rounded-full bg-primary text-white text-sm font-bold shadow-tactile hover:bg-primary-dark transition-all active:translate-y-px font-sans flex items-center gap-2 mx-auto"
                            >
                                <Icon name="g_translate" className="text-base" />
                                开始翻译
                            </button>
                            <p className="text-gray-400 font-sans text-[11px] mt-4 leading-relaxed">
                                <Icon name="info" className="text-xs align-text-bottom mr-0.5" />
                                支持最大 50MB / 100 页 PDF，翻译过程可切换其他功能
                            </p>
                        </div>
                    </div>
                ) : isProcessing ? (
                    /* ========== 翻译进行中 ========== */
                    <div className="flex flex-col items-center justify-center h-full py-12 animate-fade-in-up overflow-auto">
                        <div className="relative w-32 h-32 mb-8">
                            <div className="absolute inset-0 rounded-full border-4 border-primary/10 border-t-primary animate-spin" style={{ animationDuration: '2s' }} />
                            <div className="absolute inset-3 rounded-full border-4 border-transparent border-b-primary/40 animate-spin" style={{ animationDuration: '1.5s', animationDirection: 'reverse' }} />
                            <div className="absolute inset-0 flex items-center justify-center">
                                {progressPercent > 0 ? (
                                    <span className="text-xl font-bold text-primary font-display">{Math.round(progressPercent)}%</span>
                                ) : (
                                    <Icon name="g_translate" className="text-3xl text-primary" />
                                )}
                            </div>
                        </div>
                        <h3 className="text-lg font-bold text-ink font-display mb-4">
                            {statusLabel[status] || '处理中...'}
                        </h3>

                        {/* 显示错误信息 */}
                        {errorMsg && (
                            <p className="text-amber-600 font-sans text-sm leading-relaxed mb-4 px-4 max-w-md text-center bg-amber-50 py-2 rounded-lg">
                                <Icon name="warning" className="text-sm align-text-bottom mr-1" />
                                {errorMsg}
                            </p>
                        )}

                        {/* Encouraging Quotes with Typewriter and Fade Effect */}
                        <div className="h-20 flex items-center justify-center px-8 mb-4 min-h-[80px]">
                            <TypewriterText quotes={TRANSLATION_QUOTES} />
                        </div>

                        {retryCount > 0 && (
                            <p className="text-xs text-amber-600 font-sans mb-2">
                                <Icon name="refresh" className="text-xs align-text-bottom mr-0.5" />
                                正在重试 (第 {retryCount + 1} 次尝试)
                            </p>
                        )}
                        <button
                            onClick={handleCancel}
                            disabled={isCancelling}
                            className="mt-4 px-5 py-1.5 rounded-full border border-gray-300 text-gray-500 text-xs font-bold hover:bg-gray-50 hover:border-gray-400 transition-all font-sans flex items-center gap-1.5 disabled:opacity-50"
                        >
                            <Icon name="close" className="text-sm" />
                            {isCancelling ? '取消中...' : '取消翻译'}
                        </button>
                        <p className="text-xs text-gray-400 font-sans mt-4">
                            <Icon name="info" className="text-xs align-text-bottom mr-0.5" />
                            您可以先切换到其他功能，翻译完成后回来即可查看
                        </p>
                    </div>
                ) : status === 'failed' ? (
                    /* ========== 翻译失败 ========== */
                    <div className="flex flex-col items-center justify-center h-full py-12 animate-fade-in-up overflow-auto">
                        <div className="bg-white rounded-2xl shadow-xl border border-red-100 p-8 max-w-md w-full text-center">
                            <div className="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-4 border border-red-100">
                                <Icon name="error" className="text-3xl text-red-500" />
                            </div>
                            <h3 className="text-lg font-bold text-ink font-display mb-2">翻译未完成</h3>
                            <p className="text-gray-500 font-sans text-sm leading-relaxed mb-2">
                                {errorMsg || '翻译过程中遇到了问题'}
                            </p>
                            {retryCount >= 2 && (
                                <p className="text-amber-600 font-sans text-xs leading-relaxed mb-2">
                                    已自动重试 {retryCount} 次仍未成功
                                </p>
                            )}
                            <p className="text-gray-400 font-sans text-xs leading-relaxed mb-6">
                                可能是文件格式问题或服务暂时繁忙，请稍后重试。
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
                    /* ========== 翻译 PDF 查看器（与原文区一致：高亮、划线、引用、复制） ========== */
                    <PDFViewer
                        pdfUrl={translatedPdfUrl}
                        paperId={paperId}
                        userId={userId}
                        source="translated"
                        onPageChange={handleTranslatedPdfPageChange}
                        onNumPagesChange={handleTranslatedPdfNumPagesChange}
                        className="h-full"
                        hideToolbar={true} // Hide internal toolbar
                        scale={scale} // Controlled zoom
                    />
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
            <div className="px-6 py-3 flex items-center justify-between z-10 shrink-0 border-b border-gray-200 bg-[#f5f0e6] sticky top-0 h-[72px] shadow-sm">
                <div>
                    <h2 className="text-2xl font-bold text-ink flex items-center gap-2 font-display">
                        <Icon name="visibility" className="text-primary text-[28px]" />
                        论文视界
                    </h2>
                    {/* <p className="text-sm text-gray-500 mt-1 font-sans">Visual figures and tables</p> */}
                </div>
                <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2">
                        {onFullscreen && (
                            <button
                                onClick={onFullscreen}
                                className="w-8 h-8 rounded-lg hover:bg-white/50 flex items-center justify-center text-gray-400 hover:text-primary transition-all"
                                title="全屏显示"
                            >
                                <Icon name="chevron_left" className="text-[20px]" />
                            </button>
                        )}
                        {onMinimize && (
                            <button
                                onClick={onMinimize}
                                className="w-8 h-8 rounded-lg hover:bg-white/50 flex items-center justify-center text-gray-400 hover:text-primary transition-all"
                                title="最小化"
                            >
                                <Icon name="chevron_right" className="text-[20px]" />
                            </button>
                        )}
                    </div>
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
