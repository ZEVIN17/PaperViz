export default function Page() {
    return (
        <div style={{ padding: '2rem', fontFamily: 'system-ui' }}>
            <h1>PaperViz API Server</h1>
            <p>后端 API 服务正在运行...</p>
            <h2>可用端点：</h2>
            <ul>
                <li><code>POST /api/upload/sign</code> - 文件上传预签名 URL</li>
                <li><code>POST /api/chat</code> - AI 聊天（流式响应）</li>
                <li><code>POST /api/ocr/callback</code> - OCR 完成回调</li>
            </ul>
        </div>
    );
}
