# PaperViz 部署与测试指南 (AI 研读助手)

## 1. 环境变量配置
在项目根目录根据 `.env.example` 创建或更新 `.env.development` (本地) 和 `.env.production` (部署环境)，确保包含以下配置以正常驱动 AI 模型及解析功能：
```env
# ====== AI 研读助手 (Chat API 使用) ======
LLM_API_KEY=your_dashscope_api_key_here
LLM_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
LLM_MODEL=qwen-plus

# ====== PaddleOCR-VL (可选) ======
# PADDLE_OCR_API_URL=
# PADDLE_OCR_TOKEN=
```

## 2. 数据库迁移
使用 Supabase 控制台或 CLI 执行最新的 SQL 脚本完成表结构和策略的就绪：
1. 复制或执行 `supabase/migrations/011_add_ai_assistant.sql` 内的所有 SQL 命令。
2. 确认已新增下列表：
   - `paper_chunks` (文本长下文分片)
   - `paper_figures` (图片与图表片段)
   - `etl_tasks` (记录文件解析处理进度)
3. 确认 `papers` 表已被更新（包含 `parse_status` 和 `parse_progress` 等字段）。

## 3. 本地启动服务进行测试
由于 ETL 解析架构高度解耦，须确保前端、后端中枢、Python API 及其 Celery 队列在本地一同运行。

在项目根目录下依次执行：
1. **启动容器化服务** (启动 redis 及之前的其他服务，同时新引入 `python-celery` 消费队列)
   ```bash
   docker-compose up -d redis translation-service python-service python-celery
   ```
2. **启动系统后端 (Next.js)** 
   ```bash
   cd backend
   npm install ioredis   # 如果尚未安装缓存依赖
   npm run dev
   ```
3. **启动系统前端 (React + Vite)**
   在项目根目录下：
   ```bash
   npm run dev
   ```

## 4. 验证 Checklist
- [ ] 验证界面入口：进入 PaperViz 平台任意已有论文，或新上传一篇 PDF，等待进度完成后，右侧面板展开并切换到“研读助手”（脑部闪电 icon）。
- [ ] 验证任务调度：第一次进入该论文会看到进度为“0%”，点击【立即构建学术索引】。页面应该显示动效并逐步轮询到达 100%。如果中间遇到失败提示，请检查 Python 服务的 stdout 和 R2 存储。
- [ ] 验证流式应答 (SSE)：学术索引构建成功后（变为 100% `parsed`，会直接打开聊天界面），输入问题“帮我总结这篇文章的贡献”。等待约几秒，文字由打字机效果逐句呈现。

## 5. 生产环境部署须知
1. 后端依赖了更重的算力进行解析，建议分离或向 Worker 服务（`python-celery`）分配更高的 Docker 内存 Limits (建议不少于 1GB 内存和独立 CPU 跑道)。
2. `.env.production` 需采用真实的非开发密钥（如正确的 Cloudflare URL，避免开发测试时串库串桶）。
3. 确保外网环境的 `VITE_PYTHON_SERVICE_URL` 指向线上真实的 Python API 公网网关，从而支持前端一键发起深度解析通知。
