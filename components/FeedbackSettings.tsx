import React, { useState, useRef, useCallback } from 'react';
import { Icon } from '../components/Icon';
import { submitFeedback, getUserFeedback, FeedbackType, UserFeedback } from '../lib/api';

const FEEDBACK_TYPES: { value: FeedbackType; label: string; icon: string; description: string }[] = [
    { value: 'bug_report', label: '系统崩溃/错误', icon: 'bug_report', description: '报告系统故障、功能异常等问题' },
    { value: 'feature_request', label: '功能建议', icon: 'tips_and_updates', description: '提出新功能需求或改进建议' },
    { value: 'experience', label: '用户体验', icon: 'sentiment_satisfied', description: '分享使用体验、界面优化建议等' },
    { value: 'other', label: '其他反馈', icon: 'forum', description: '其他类型的反馈和建议' },
];

const MAX_IMAGES = 5;
const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5MB

// 防重复提交时间间隔（毫秒）
const SUBMIT_COOLDOWN = 60000; // 1分钟冷却

export const FeedbackSettings: React.FC = () => {
    const [feedbackType, setFeedbackType] = useState<FeedbackType>('bug_report');
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [images, setImages] = useState<File[]>([]);
    const [imagePreviewUrls, setImagePreviewUrls] = useState<string[]>([]);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submitSuccess, setSubmitSuccess] = useState(false);
    const [error, setError] = useState('');
    const [history, setHistory] = useState<UserFeedback[]>([]);
    const [isLoadingHistory, setIsLoadingHistory] = useState(true);
    const fileInputRef = useRef<HTMLInputElement>(null);
    // 防重复提交：记录上次提交时间
    const lastSubmitTimeRef = useRef<number>(0);

    // 加载历史反馈
    React.useEffect(() => {
        loadHistory();
    }, []);

    const loadHistory = async () => {
        try {
            setIsLoadingHistory(true);
            const { feedback } = await getUserFeedback();
            setHistory(feedback || []);
        } catch (err) {
            console.error('加载历史反馈失败:', err);
        } finally {
            setIsLoadingHistory(false);
        }
    };

    const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        if (images.length + files.length > MAX_IMAGES) {
            setError(`最多只能上传 ${MAX_IMAGES} 张图片`);
            return;
        }

        const validFiles: File[] = [];
        const newPreviewUrls: string[] = [];

        files.forEach(file => {
            if (file.size > MAX_IMAGE_SIZE) {
                setError(`图片 ${file.name} 超过 5MB 限制`);
                return;
            }
            if (!file.type.startsWith('image/')) {
                setError(`文件 ${file.name} 不是图片格式`);
                return;
            }
            validFiles.push(file);
            newPreviewUrls.push(URL.createObjectURL(file));
        });

        if (validFiles.length > 0) {
            setImages([...images, ...validFiles]);
            setImagePreviewUrls([...imagePreviewUrls, ...newPreviewUrls]);
            setError('');
        }

        // 清空 input 以便再次选择相同文件
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const handleRemoveImage = (index: number) => {
        const newImages = [...images];
        const newPreviews = [...imagePreviewUrls];
        newImages.splice(index, 1);
        newPreviews.splice(index, 1);
        setImages(newImages);
        setImagePreviewUrls(newPreviews);
    };

    const handleSubmit = async () => {
        // 防重复提交检查
        const now = Date.now();
        if (now - lastSubmitTimeRef.current < SUBMIT_COOLDOWN) {
            setError('提交过于频繁，请稍后再试');
            return;
        }

        if (!title.trim()) {
            setError('请输入反馈标题');
            return;
        }
        if (!description.trim()) {
            setError('请输入反馈描述');
            return;
        }

        setIsSubmitting(true);
        setError('');

        try {
            await submitFeedback({
                feedbackType,
                title: title.trim(),
                description: description.trim(),
                images,
            });

            // 记录提交时间
            lastSubmitTimeRef.current = now;

            setSubmitSuccess(true);
            setTitle('');
            setDescription('');
            setImages([]);
            setImagePreviewUrls([]);

            // 重新加载历史
            await loadHistory();

            // 3秒后隐藏成功提示
            setTimeout(() => {
                setSubmitSuccess(false);
            }, 3000);
        } catch (err: any) {
            // 如果是速率限制错误，显示具体信息
            if (err.message?.includes('频繁') || err.message?.includes('上限')) {
                setError(err.message);
            } else {
                setError(err.message || '提交失败，请稍后重试');
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    const getStatusBadge = (status: string) => {
        const statusMap: Record<string, { bg: string; text: string; label: string }> = {
            pending: { bg: 'bg-yellow-100', text: 'text-yellow-700', label: '待处理' },
            reviewed: { bg: 'bg-blue-100', text: 'text-blue-700', label: '已查看' },
            resolved: { bg: 'bg-green-100', text: 'text-green-700', label: '已解决' },
            rejected: { bg: 'bg-gray-100', text: 'text-gray-700', label: '已驳回' },
        };
        const config = statusMap[status] || statusMap.pending;
        return (
            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${config.bg} ${config.text}`}>
                {config.label}
            </span>
        );
    };

    const getTypeLabel = (type: FeedbackType) => {
        const typeMap: Record<FeedbackType, string> = {
            bug_report: '系统崩溃/错误',
            feature_request: '功能建议',
            experience: '用户体验',
            other: '其他反馈',
        };
        return typeMap[type] || type;
    };

    const formatDate = (dateString: string) => {
        return new Date(dateString).toLocaleDateString('zh-CN', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    };

    return (
        <div className="space-y-8 animate-fade-in-up">
            {/* 提交表单 */}
            <div className="bg-white rounded-xl border border-gray-200 p-6">
                <h3 className="text-lg font-bold text-ink mb-4">提交反馈</h3>
                <p className="text-sm text-gray-500 mb-6">
                    遇到问题或有建议？告诉我们，帮助我们改进产品！
                </p>

                {/* 反馈类型选择 */}
                <div className="mb-6">
                    <label className="block text-sm font-bold text-gray-700 mb-3">反馈类型</label>
                    <div className="grid grid-cols-2 gap-3">
                        {FEEDBACK_TYPES.map(type => (
                            <button
                                key={type.value}
                                onClick={() => setFeedbackType(type.value)}
                                className={`flex items-start gap-3 p-3 rounded-lg border-2 text-left transition-all duration-300 ${feedbackType === type.value
                                    ? 'border-primary bg-primary/[0.04] shadow-[0_8px_16px_-6px_rgba(160,82,45,0.3)] ring-1 ring-primary/30 transform -translate-y-[2px] relative z-10'
                                    : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50 hover:shadow-sm'
                                    }`}
                            >
                                <Icon name={type.icon} className={`text-xl mt-0.5 ${feedbackType === type.value ? 'text-primary' : 'text-gray-400'}`} />
                                <div>
                                    <div className={`text-sm font-bold ${feedbackType === type.value ? 'text-primary' : 'text-ink'}`}>
                                        {type.label}
                                    </div>
                                    <div className="text-xs text-gray-500 mt-0.5">{type.description}</div>
                                </div>
                            </button>
                        ))}
                    </div>
                </div>

                {/* 标题输入 */}
                <div className="mb-4">
                    <label className="block text-sm font-bold text-gray-700 mb-2">标题</label>
                    <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="简要描述问题或建议"
                        className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                        maxLength={100}
                    />
                    <div className="text-xs text-gray-400 mt-1 text-right">{title.length}/100</div>
                </div>

                {/* 描述输入 */}
                <div className="mb-4">
                    <label className="block text-sm font-bold text-gray-700 mb-2">详细描述</label>
                    <textarea
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="请详细描述您遇到的问题或建议，以便我们更好地理解和解决"
                        className="w-full border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all resize-none"
                        rows={5}
                        maxLength={2000}
                    />
                    <div className="text-xs text-gray-400 mt-1 text-right">{description.length}/2000</div>
                </div>

                {/* 图片上传 */}
                <div className="mb-6">
                    <label className="block text-sm font-bold text-gray-700 mb-2">
                        截图/图片附件
                        <span className="font-normal text-gray-400 ml-2">(可选，最多 {MAX_IMAGES} 张)</span>
                    </label>

                    {/* 已上传的图片预览 */}
                    {imagePreviewUrls.length > 0 && (
                        <div className="flex flex-wrap gap-3 mb-3">
                            {imagePreviewUrls.map((url, index) => (
                                <div key={index} className="relative group">
                                    <img
                                        src={url}
                                        alt={`预览 ${index + 1}`}
                                        className="w-20 h-20 object-cover rounded-lg border border-gray-200"
                                    />
                                    <button
                                        onClick={() => handleRemoveImage(index)}
                                        className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-md"
                                    >
                                        <Icon name="x" className="text-xs" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* 上传按钮 */}
                    {images.length < MAX_IMAGES && (
                        <button
                            onClick={() => fileInputRef.current?.click()}
                            className="flex items-center gap-2 px-4 py-2 border-2 border-dashed border-gray-300 rounded-lg text-sm font-medium text-gray-500 hover:border-primary hover:text-primary transition-colors"
                        >
                            <Icon name="upload" className="text-lg" />
                            添加图片
                        </button>
                    )}
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleImageSelect}
                        className="hidden"
                    />
                </div>

                {/* 错误提示 */}
                {error && (
                    <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-600">
                        {error}
                    </div>
                )}

                {/* 成功提示 */}
                {submitSuccess && (
                    <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded-lg text-sm text-green-600 flex items-center gap-2">
                        <Icon name="check_circle" className="text-lg" />
                        反馈提交成功，感谢您的宝贵意见！
                    </div>
                )}

                {/* 提交按钮 */}
                <button
                    onClick={handleSubmit}
                    disabled={isSubmitting || !title.trim() || !description.trim()}
                    className={`w-full py-3 rounded-lg font-bold text-white transition-all ${isSubmitting || !title.trim() || !description.trim()
                        ? 'bg-gray-300 cursor-not-allowed'
                        : 'bg-primary hover:bg-primary-dark shadow-md hover:shadow-lg'
                        }`}
                >
                    {isSubmitting ? (
                        <span className="flex items-center justify-center gap-2">
                            <Icon name="loader" className="animate-spin" />
                            提交中...
                        </span>
                    ) : (
                        '提交反馈'
                    )}
                </button>

                {/* 隐私合规提示 */}
                <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <div className="flex items-start gap-2">
                        <Icon name="info" className="text-amber-500 text-lg mt-0.5 flex-shrink-0" />
                        <p className="text-xs text-amber-700 font-bold">
                            安全提示：提交反馈即表示您同意平台仅将提交的内容用于应用排错。
                            请勿上传包含身份证、人脸、银行卡等个人敏感隐私信息的截图，以免造成信息泄露风险。
                        </p>
                    </div>
                </div>
            </div>

            {/* 历史反馈 */}
            <div className="bg-white rounded-xl border border-gray-200 p-6">
                <h3 className="text-lg font-bold text-ink mb-4">我的反馈记录</h3>

                {isLoadingHistory ? (
                    <div className="flex items-center justify-center py-8">
                        <Icon name="loader" className="animate-spin text-primary text-2xl" />
                    </div>
                ) : history.length === 0 ? (
                    <div className="text-center py-8 text-gray-400">
                        <Icon name="chat_bubble" className="text-4xl mb-2 opacity-50" />
                        <p>暂无反馈记录</p>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {history.map(item => (
                            <div key={item.id} className="p-4 border border-gray-200 rounded-lg hover:border-gray-300 transition-colors">
                                <div className="flex items-start justify-between mb-2">
                                    <div className="flex-1">
                                        <div className="flex items-center gap-2 mb-1">
                                            <span className="text-xs font-medium text-gray-500 bg-gray-100 px-2 py-0.5 rounded">
                                                {getTypeLabel(item.feedback_type)}
                                            </span>
                                            {getStatusBadge(item.status)}
                                        </div>
                                        <h4 className="font-bold text-ink">{item.title}</h4>
                                    </div>
                                    <span className="text-xs text-gray-400 whitespace-nowrap ml-4">
                                        {formatDate(item.created_at)}
                                    </span>
                                </div>
                                <p className="text-sm text-gray-600 mb-2 line-clamp-2">{item.description}</p>
                                {item.images && item.images.length > 0 && (
                                    <div className="flex gap-2 mt-2">
                                        {item.images.map((img, idx) => (
                                            <a
                                                key={idx}
                                                href={img}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="w-12 h-12 rounded border border-gray-200 overflow-hidden hover:opacity-80 transition-opacity"
                                            >
                                                <img src={img} alt={`附件 ${idx + 1}`} className="w-full h-full object-cover" />
                                            </a>
                                        ))}
                                    </div>
                                )}
                                {item.admin_notes && (
                                    <div className="mt-4 p-3.5 bg-[#a0522d]/[0.05] border-l-4 border-[#a0522d] rounded-r-lg">
                                        <div className="font-bold text-sm text-[#a0522d] mb-1">
                                            管理员回复：
                                        </div>
                                        <div className="text-sm text-gray-700 leading-relaxed">
                                            {item.admin_notes}
                                        </div>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};
