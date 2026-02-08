import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';

const Login: React.FC = () => {
  const navigate = useNavigate();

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

            <form className="flex flex-col gap-8 mt-2" onSubmit={(e) => { e.preventDefault(); navigate('/dashboard'); }}>
                <div className="flex flex-col gap-2">
                    <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-ink/80">电子邮箱</label>
                    <input 
                        type="email" 
                        placeholder="请输入您的edu教育邮箱" 
                        className="w-full bg-transparent border-t-0 border-l-0 border-r-0 border-b-[1.5px] border-primary rounded-none px-0 py-3 font-mono text-lg text-ink placeholder:text-gray-400 focus:ring-0 focus:border-primary transition-all outline-none"
                    />
                </div>
                <div className="flex flex-col gap-2">
                    <div className="flex justify-between items-baseline">
                         <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-ink/80">密码</label>
                         <button type="button" onClick={() => navigate('/reset-password')} className="text-xs text-primary hover:underline opacity-80">忘记密钥？</button>
                    </div>
                    <input 
                        type="password" 
                        placeholder="••••••••••••" 
                        className="w-full bg-transparent border-t-0 border-l-0 border-r-0 border-b-[1.5px] border-primary rounded-none px-0 py-3 font-mono text-lg text-ink placeholder:text-gray-400 focus:ring-0 focus:border-primary transition-all outline-none"
                    />
                </div>
            
                <div className="mt-4 flex flex-col items-center gap-4 w-full font-sans">
                    <button type="submit" className="w-full py-3 px-6 rounded-lg bg-primary text-white font-medium hover:bg-primary-dark transition-colors shadow-tactile active:shadow-tactile-pressed active:translate-y-[1px]">
                        开始阅读
                    </button>
                    <button type="button" onClick={() => navigate('/register')} className="w-full py-3 px-6 rounded-lg border border-primary/50 text-primary font-medium hover:bg-primary/5 transition-colors">
                        没有账户？立即注册
                    </button>
                </div>
            </form>

            <div className="text-center font-mono text-[10px] text-ink/40 uppercase tracking-widest">Since 2026</div>
        </div>
      </main>

      <footer className="relative z-10 py-6 text-center">
        <div className="flex justify-center gap-6 opacity-60 font-sans text-xs">
            <a href="#" className="hover:underline">隐私政策</a>
            <span>•</span>
            <a href="#" className="hover:underline">服务条款</a>
        </div>
      </footer>
    </div>
  );
};

export default Login;