import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { supabase } from '../lib/supabase';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
/**
 * 教育邮箱验证函数
 * 只允许 .edu 或 .edu.cn 结尾的邮箱
 */
const isEduEmail = (email: string): boolean => {
  const eduRegex = /(\.edu|\.edu\.cn)$/i;
  return eduRegex.test(email);
};

const Register: React.FC = () => {
  const navigate = useNavigate();
  const [countdown, setCountdown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [step, setStep] = useState<'register' | 'verify'>('register');
  const [showPassword, setShowPassword] = useState(false);  // 显示/隐藏密码

  // Modal 状态
  const [showModal, setShowModal] = useState(false);
  const [modalContent, setModalContent] = useState('');
  const [modalTitle, setModalTitle] = useState('');


  // 表单状态
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    verificationCode: ''
  });

  // 用户协议勾选状态
  const [agreedToTerms, setAgreedToTerms] = useState(false);

  // Countdown timer effect
  useEffect(() => {
    let timer: any;
    if (countdown > 0) {
      timer = setInterval(() => {
        setCountdown((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [countdown]);

  /**
   * 阶段一：提交注册信息，发送验证码
   * 使用 signUp 创建用户（邮箱确认模式）
   */
  const handleSendCode = async () => {
    if (countdown > 0) return;

    setError('');
    setSuccess('');

    // 1. 验证必填字段
    if (!formData.email || !formData.password || !formData.fullName) {
      setError('请填写所有必填字段');
      return;
    }

    // 1.5 验证用户协议勾选
    if (!agreedToTerms) {
      setError('请先阅读并同意《用户服务协议》和《隐私政策》');
      return;
    }

    // 2. 拦截非教育邮箱
    if (!isEduEmail(formData.email)) {
      setError('抱歉，PaperViz 仅限高校师生使用，请使用 .edu 或 .edu.cn 邮箱注册');
      return;
    }

    // 3. 验证密码长度
    if (formData.password.length < 6) {
      setError('密码长度至少6位');
      return;
    }

    setLoading(true);

    try {
      // 4. 使用 signUp 创建用户（Supabase 会发送确认邮件）
      const { data, error } = await supabase.auth.signUp({
        email: formData.email,
        password: formData.password,
        options: {
          data: {
            full_name: formData.fullName,
          },
        }
      });

      if (error) throw error;

      // 5. 检查返回状态
      if (data.user && data.user.identities && data.user.identities.length === 0) {
        // 用户已存在
        throw new Error('该邮箱已注册，请直接登录');
      }

      // 6. 发送成功
      setSuccess('确认邮件已发送到您的邮箱，请点击邮件中的链接完成注册！');
      setCountdown(60);

      // 注意：Supabase 默认发送的是确认链接，不是 OTP
      // 用户点击链接后会自动跳转回来并完成注册

    } catch (err: any) {
      if (err.message.includes('already registered') || err.message.includes('已注册')) {
        setError('该邮箱已注册，请直接登录');
      } else {
        setError(err.message || '发送验证邮件失败，请重试');
      }
    } finally {
      setLoading(false);
    }
  };

  /**
   * 重新发送验证邮件
   */
  const handleResendEmail = async () => {
    if (countdown > 0) return;

    setLoading(true);
    setError('');

    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: formData.email,
      });

      if (error) throw error;

      setSuccess('确认邮件已重新发送！');
      setCountdown(60);
    } catch (err: any) {
      setError(err.message || '发送失败，请重试');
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
        <div className="absolute top-[15%] right-[10%] w-64 h-64 bg-accent/5 rounded-full blur-3xl animate-pulse"></div>
        <div className="absolute bottom-[20%] left-[15%] w-96 h-96 bg-primary/10 rounded-full blur-3xl"></div>
      </div>

      <header className="relative z-20 flex items-center justify-between px-6 py-6 md:px-12">
        <Logo onClick={() => navigate('/')} size="md" />
      </header>

      <main className="relative z-10 flex-grow flex items-center justify-center p-4">
        <div className="relative w-full max-w-[480px] bg-paper border border-primary/30 rounded-[2rem] shadow-2xl p-8 md:p-12 flex flex-col gap-8 transition-all duration-300 group">

          <div className="flex flex-col gap-2 text-center md:text-left">
            <button
              onClick={() => navigate('/')}
              className="w-12 h-12 rounded-full bg-primary/5 hover:bg-primary/10 text-primary flex items-center justify-center mb-2 mx-auto md:mx-0 transition-all duration-200"
              title="返回首页"
            >
              <Icon name="home" className="text-2xl" />
            </button>
            <h2 className="text-4xl font-bold tracking-tight leading-tight">
              加入 PaperViz
            </h2>
            <p className="text-ink/60 text-lg italic font-serif">
              开启您的深度研读之旅
            </p>
          </div>

          {/* 错误/成功提示 */}
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
              {error}
            </div>
          )}
          {success && (
            <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-lg text-sm">
              {success}
            </div>
          )}

          <div className="flex flex-col gap-5 mt-2">
            {/* Full Name */}
            <div className="flex flex-col gap-2">
              <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-ink/80">姓名</label>
              <input
                type="text"
                placeholder="Researcher"
                value={formData.fullName}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                required
                className="w-full bg-transparent border-t-0 border-l-0 border-r-0 border-b-[1.5px] border-primary rounded-none px-0 py-2.5 font-mono text-lg text-ink placeholder:text-gray-400 focus:ring-0 focus:border-primary transition-all outline-none"
              />
            </div>

            {/* Email */}
            <div className="flex flex-col gap-2">
              <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-ink/80">教育邮箱</label>
              <input
                type="email"
                placeholder="your_name@university.edu.cn"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                required
                className="w-full bg-transparent border-t-0 border-l-0 border-r-0 border-b-[1.5px] border-primary rounded-none px-0 py-2.5 font-mono text-lg text-ink placeholder:text-gray-400 focus:ring-0 focus:border-primary transition-all outline-none"
              />
              <p className="text-xs text-ink/50">仅支持 .edu 或 .edu.cn 结尾的教育邮箱</p>
            </div>

            {/* Password */}
            <div className="flex flex-col gap-2">
              <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-ink/80">设置密码</label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  placeholder="设置安全密钥"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  required
                  minLength={6}
                  className="w-full bg-transparent border-t-0 border-l-0 border-r-0 border-b-[1.5px] border-primary rounded-none px-0 py-2.5 pr-10 font-mono text-lg text-ink placeholder:text-gray-400 focus:ring-0 focus:border-primary transition-all outline-none"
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
              <p className="text-xs text-ink/50">密码需包含大小写字母和数字，至少6位</p>
            </div>

            {/* 用户协议勾选 */}
            <div className="mt-4 flex flex-start gap-3">
              <div className="flex-shrink-0 mt-0.5">
                <input
                  type="checkbox"
                  id="agreedToTerms"
                  checked={agreedToTerms}
                  onChange={(e) => setAgreedToTerms(e.target.checked)}
                  className="w-4 h-4 text-primary border-gray-300 rounded focus:ring-primary cursor-pointer"
                />
              </div>
              <label htmlFor="agreedToTerms" className="text-xs text-ink/70 leading-relaxed">
                我已阅读并同意
                <a
                  href="#"
                  onClick={(e) => openModal(e, '用户注册法律声明与前置合规告知书', '/docs/用户注册法律声明与前置合规告知书.md')}
                  className="text-primary hover:underline mx-1"
                >
                  《用户注册法律声明与前置合规告知书》
                </a>
                和
                <a
                  href="#"
                  onClick={(e) => openModal(e, '隐私政策', '/docs/隐私政策.md')}
                  className="text-primary hover:underline mx-1"
                >
                  《隐私政策》
                </a>
              </label>
            </div>

            <div className="mt-6 flex flex-col items-center gap-4 w-full font-sans">
              <button
                type="button"
                onClick={handleSendCode}
                disabled={loading || (countdown > 0 && Boolean(success))}
                className="w-full py-3 px-6 rounded-lg bg-primary text-white font-medium hover:bg-primary-dark transition-colors shadow-tactile active:shadow-tactile-pressed active:translate-y-[1px] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? '发送中...' : countdown > 0 ? `${countdown}s 后可重发` : '同意并发送验证邮件'}
              </button>

              {success && countdown === 0 && (
                <button
                  type="button"
                  onClick={handleResendEmail}
                  disabled={loading}
                  className="w-full py-3 px-6 rounded-lg border border-green-500 text-green-600 font-medium hover:bg-green-50 transition-colors"
                >
                  重新发送验证邮件
                </button>
              )}

              <button
                type="button"
                onClick={() => navigate('/login')}
                className="w-full py-3 px-6 rounded-lg border border-primary/50 text-primary font-medium hover:bg-primary/5 transition-colors"
              >
                已有账户？立即登录
              </button>
            </div>
          </div>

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

export default Register;