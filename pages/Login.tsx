import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { supabase } from '../lib/supabase';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const Login: React.FC = () => {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [showPassword, setShowPassword] = useState(false);  // 显示/隐藏密码

    // Modal 状态
    const [showModal, setShowModal] = useState(false);
    const [modalContent, setModalContent] = useState('');
    const [modalTitle, setModalTitle] = useState('');

    // 表单状态
    const [formData, setFormData] = useState({
        email: '',
        password: ''
    });

    // 处理登录
    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setLoading(true);

        try {
            // 验证字段
            if (!formData.email || !formData.password) {
                throw new Error('请填写所有字段');
            }

            // 使用 Supabase 登录
            const { data, error } = await supabase.auth.signInWithPassword({
                email: formData.email,
                password: formData.password,
            });

            if (error) throw error;

            if (data.session) {
                // 登录成功，跳转到 Dashboard
                navigate('/dashboard');
            }
        } catch (err: any) {
            setError(err.message || '登录失败，请检查邮箱和密码');
        } finally {
            setLoading(false);
        }
    };

    /**
     * 打开协议弹窗
     */
    const openModal = async (e: React.MouseEvent, title: string, url: string) => {
        e.preventDefault();
        setModalTitle(title);
        setModalContent('加载中...');
        setShowModal(true);
        try {
            const res = await fetch(`${url}?t=${new Date().getTime()}`);
            if (!res.ok) throw new Error('网络响应异常');
            const text = await res.text();
            setModalContent(text);
        } catch (err) {
            setModalContent('无法加载内容，请稍后重试。');
        }
    };

    return (
        <div className="min-h-screen bg-background-light flex flex-col font-display text-ink relative overflow-hidden transition-colors duration-300">
            <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
                {/* Abstract background blobs */}
                <div className="absolute top-[15%] left-[10%] w-64 h-64 bg-primary/5 rounded-full blur-3xl animate-pulse"></div>
                <div className="absolute bottom-[20%] right-[15%] w-96 h-96 bg-primary/10 rounded-full blur-3xl"></div>
            </div>

            <header className="relative z-20 flex items-center justify-between px-6 py-6 md:px-12">
                <Logo onClick={() => navigate('/')} size="md" />
            </header>

            <main className="relative z-10 flex-grow flex items-center justify-center p-4">
                <div className="relative w-full max-w-[480px] bg-paper border border-primary/30 rounded-[2rem] shadow-2xl p-8 md:p-12 flex flex-col gap-8 transition-all duration-300">

                    <div className="flex flex-col gap-2 text-center md:text-left">
                        {/* Home Return Button */}
                        <button
                            onClick={() => navigate('/')}
                            className="w-12 h-12 rounded-full bg-primary/5 hover:bg-primary/10 text-primary flex items-center justify-center mb-2 mx-auto md:mx-0 transition-all duration-200"
                            title="返回首页"
                        >
                            <Icon name="home" className="text-2xl" />
                        </button>
                        <h2 className="text-4xl font-bold tracking-tight leading-tight">欢迎回来</h2>
                        <p className="text-ink/60 text-lg italic font-serif">验证您的身份，继续研读之旅</p>
                    </div>

                    {/* 错误提示 */}
                    {error && (
                        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                            {error}
                        </div>
                    )}

                    <form className="flex flex-col gap-8 mt-2" onSubmit={handleLogin}>
                        <div className="flex flex-col gap-2">
                            <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-ink/80">电子邮箱</label>
                            <input
                                type="email"
                                placeholder="请输入您的edu教育邮箱"
                                value={formData.email}
                                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                required
                                className="w-full bg-transparent border-t-0 border-l-0 border-r-0 border-b-[1.5px] border-primary rounded-none px-0 py-3 font-mono text-lg text-ink placeholder:text-gray-400 focus:ring-0 focus:border-primary transition-all outline-none"
                            />
                        </div>
                        <div className="flex flex-col gap-2">
                            <div className="flex justify-between items-baseline">
                                <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-ink/80">密码</label>
                                <button type="button" onClick={() => navigate('/reset-password')} className="text-xs text-primary hover:underline opacity-80">忘记密钥？</button>
                            </div>
                            <div className="relative">
                                <input
                                    type={showPassword ? "text" : "password"}
                                    placeholder="••••••••••••"
                                    value={formData.password}
                                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                                    required
                                    className="w-full bg-transparent border-t-0 border-l-0 border-r-0 border-b-[1.5px] border-primary rounded-none px-0 py-3 pr-10 font-mono text-lg text-ink placeholder:text-gray-400 focus:ring-0 focus:border-primary transition-all outline-none"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-0 top-1/2 -translate-y-1/2 text-ink/50 hover:text-primary transition-colors p-2"
                                    title={showPassword ? "隐藏密码" : "显示密码"}
                                >
                                    <Icon name={showPassword ? "visibility_off" : "visibility"} className="text-xl" />
                                </button>
                            </div>
                        </div>

                        <div className="mt-4 flex flex-col items-center gap-4 w-full font-sans">
                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full py-3 px-6 rounded-lg bg-primary text-white font-medium hover:bg-primary-dark transition-colors shadow-tactile active:shadow-tactile-pressed active:translate-y-[1px] disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {loading ? '登录中...' : '开始阅读'}
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate('/register')}
                                className="w-full py-3 px-6 rounded-lg border border-primary/50 text-primary font-medium hover:bg-primary/5 transition-colors"
                            >
                                没有账户？立即注册
                            </button>
                        </div>
                    </form>

                    <div className="text-center font-mono text-[10px] text-ink/40 uppercase tracking-widest">Since 2026</div>
                </div>
            </main>

            <footer className="relative z-10 py-6 text-center">
                <div className="flex justify-center gap-6 opacity-60 font-sans text-xs">
                    <a href="#" onClick={(e) => openModal(e, '隐私政策', '/docs/隐私政策.md')} className="hover:underline">隐私政策</a>
                    <span>•</span>
                    <a href="#" onClick={(e) => openModal(e, '【PaperViz】产品合规法律声明与开源知识产权公告', '/docs/PaperViz 产品合规法律声明与开源知识产权公告.md')} className="hover:underline">服务条款</a>
                </div>
            </footer>

            {showModal && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-ink/40 backdrop-blur-sm">
                    <div className="bg-paper w-full max-w-4xl max-h-[85vh] rounded-[2rem] shadow-2xl flex flex-col overflow-hidden animate-fade-in border border-primary/20">
                        <div className="flex items-center justify-between px-8 py-5 border-b border-primary/10 bg-primary/5">
                            <h3 className="text-xl font-bold text-ink tracking-tight font-display">{modalTitle}</h3>
                            <button
                                type="button"
                                onClick={() => setShowModal(false)}
                                className="w-8 h-8 rounded-full bg-primary/5 hover:bg-primary/10 text-primary flex items-center justify-center transition-all duration-200"
                            >
                                <Icon name="close" className="text-xl" />
                            </button>
                        </div>
                        <div className="p-8 overflow-y-auto prose prose-sm md:prose-base max-w-none text-ink/80" style={{ maxWidth: '100%' }}>
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {modalContent}
                            </ReactMarkdown>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Login;