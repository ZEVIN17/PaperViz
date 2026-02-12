-- ============================================
-- 阶段二初始化：AI 辅助、翻译与 Demo 恢复
-- 1. 为 paper_metadata 表添加 translation 字段
-- 2. 更新 handle_new_user 函数，自动预填 Demo 论文及元数据
-- 3. 为现有用户补全 Demo 数据（含元数据和翻译）
-- ============================================

-- 1. 数据库 Schema 更新
ALTER TABLE public.paper_metadata 
ADD COLUMN IF NOT EXISTS translation TEXT;

-- 2. 更新 handle_new_user 函数
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    project_id UUID;
    paper_id UUID;
BEGIN
    -- 1. 创建 User Profile
    INSERT INTO public.profiles (id, display_name)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', 'Researcher')
    )
    ON CONFLICT (id) DO NOTHING;

    -- 2. 创建默认项目 "欢迎来到PaperViz"
    INSERT INTO public.projects (user_id, title, subtitle, color)
    VALUES (NEW.id, '欢迎来到PaperViz', '快速上手指南', '#782F2F')
    RETURNING id INTO project_id;

    -- 3. 创建 Demo 论文 "Attention Is All You Need"
    INSERT INTO public.papers (user_id, project_id, title, filename, file_url, status, authors, year)
    VALUES (
        NEW.id, 
        project_id, 
        'Attention Is All You Need', 
        'Attention is all you need.pdf', 
        '/papers/Attention is all you need.pdf', 
        'ready', 
        'Ashish Vaswani, Noam Shazeer, Niki Parmar, et al.', 
        2017
    )
    RETURNING id INTO paper_id;

    -- 4. 插入 Demo 论文元数据（带翻译）
    -- Abstract
    INSERT INTO public.paper_metadata (paper_id, section_type, section_title, content, translation, sort_order)
    VALUES (
        paper_id, 
        'abstract', 
        'Abstract', 
        'The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder. The best performing models also connect the encoder and decoder through an attention mechanism. We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.', 
        '主流的序列转换模型基于复杂的循环或卷积神经网络，其中包括编码器和解码器。表现最好的模型还通过注意力机制连接编码器和解码器。我们提出了一种新的简单网络架构 Transformer，完全基于注意力机制，彻底抛弃了循环和卷积。', 
        1
    );

    -- Introduction
    INSERT INTO public.paper_metadata (paper_id, section_type, section_title, content, translation, sort_order)
    VALUES (
        paper_id, 
        'introduction', 
        '1. Introduction', 
        'Recurrent neural networks, long short-term memory and gated recurrent neural networks in particular, have been firmly established as state of the art approaches in sequence modeling and transduction problems such as language modeling and machine translation. Numerous efforts have since continued to push the boundaries of recurrent language models and encoder-decoder architectures.', 
        '循环神经网络，特别是长短期记忆（LSTM）和门控循环神经网络（GRU），已被牢固确立为序列建模和转换问题（如语言建模和机器翻译）的最先进方法。此后，许多努力继续推动循环语言模型和编码器-解码器架构的边界。', 
        2
    );

    RETURN NEW;
END;
$$;

-- 3. 为现有用户补全 Demo 数据
DO $$
DECLARE
    user_rec RECORD;
    new_project_id UUID;
    new_paper_id UUID;
BEGIN
    FOR user_rec IN SELECT id FROM auth.users LOOP
        -- 检查该用户是否已有 "欢迎来到PaperViz" 项目
        IF NOT EXISTS (SELECT 1 FROM public.projects WHERE user_id = user_rec.id AND title = '欢迎来到PaperViz') THEN
            
            -- 创建项目
            INSERT INTO public.projects (user_id, title, subtitle, color)
            VALUES (user_rec.id, '欢迎来到PaperViz', '快速上手指南', '#782F2F')
            RETURNING id INTO new_project_id;
            
            -- 创建论文
            INSERT INTO public.papers (user_id, project_id, title, filename, file_url, status, authors, year)
            VALUES (
                user_rec.id, 
                new_project_id, 
                'Attention Is All You Need', 
                'Attention is all you need.pdf', 
                '/papers/Attention is all you need.pdf', 
                'ready', 
                'Ashish Vaswani, Noam Shazeer, Niki Parmar, et al.', 
                2017
            )
            RETURNING id INTO new_paper_id;
            
            -- 插入 Demo 论文元数据（带翻译）
            -- Abstract
            INSERT INTO public.paper_metadata (paper_id, section_type, section_title, content, translation, sort_order)
            VALUES (
                new_paper_id, 
                'abstract', 
                'Abstract', 
                'The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder. The best performing models also connect the encoder and decoder through an attention mechanism. We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.', 
                '主流的序列转换模型基于复杂的循环或卷积神经网络，其中包括编码器和解码器。表现最好的模型还通过注意力机制连接编码器和解码器。我们提出了一种新的简单网络架构 Transformer，完全基于注意力机制，彻底抛弃了循环和卷积。', 
                1
            );

            -- Introduction
            INSERT INTO public.paper_metadata (paper_id, section_type, section_title, content, translation, sort_order)
            VALUES (
                new_paper_id, 
                'introduction', 
                '1. Introduction', 
                'Recurrent neural networks, long short-term memory and gated recurrent neural networks in particular, have been firmly established as state of the art approaches in sequence modeling and transduction problems such as language modeling and machine translation. Numerous efforts have since continued to push the boundaries of recurrent language models and encoder-decoder architectures.', 
                '循环神经网络，特别是长短期记忆（LSTM）和门控循环神经网络（GRU），已被牢固确立为序列建模和转换问题（如语言建模和机器翻译）的最先进方法。此后，许多努力继续推动循环语言模型和编码器-解码器架构的边界。', 
                2
            );
            
            RAISE NOTICE '已为用户 % 恢复 Demo 数据', user_rec.id;
        END IF;
    END LOOP;
END $$;
