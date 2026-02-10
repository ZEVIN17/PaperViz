import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

/**
 * 处理 Supabase 认证回调
 * 因为使用 HashRouter，需要将 Supabase 的重定向 URL 转换为 Hash 格式
 * 例如: /auth/update-password#access_token=xxx -> /#/auth/update-password?access_token=xxx
 */
const handleAuthCallback = () => {
  const url = new URL(window.location.href);
  const hash = window.location.hash;
  const pathname = window.location.pathname;

  // 检测是否是 Supabase 重置密码回调（URL 中包含 access_token）
  // Supabase 的回调格式: /auth/update-password#access_token=xxx&type=recovery...
  if (pathname === '/auth/update-password' && hash.includes('access_token')) {
    // 将 URL 转换为 HashRouter 格式
    // 从 /auth/update-password#access_token=xxx 转换为 /#/auth/update-password#access_token=xxx
    const newUrl = `${url.origin}/#/auth/update-password${hash}`;
    window.location.replace(newUrl);
    return true; // 表示正在重定向，不要渲染应用
  }

  // 检测其他 Supabase 回调路径
  if (pathname !== '/' && pathname !== '' && !hash.startsWith('#/')) {
    // 如果是非根路径且不是 HashRouter 格式，尝试转换
    if (hash) {
      // 有 hash 参数（可能是 access_token），保留它
      const newUrl = `${url.origin}/#${pathname}${hash}`;
      window.location.replace(newUrl);
      return true;
    }
  }

  return false; // 不需要重定向
};

// 先处理认证回调
if (!handleAuthCallback()) {
  // 如果不需要重定向，渲染应用
  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error("Could not find root element to mount to");
  }

  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}