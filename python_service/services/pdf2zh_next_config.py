"""
PDFMathTranslate-next (pdf2zh_next) 2.0 Settings Factory

Builds a validated SettingsModel for calling do_translate_async_stream.
Supports QwenMT (DashScope dedicated MT) and OpenAI-compatible engines.
"""

import logging
import os
from pathlib import Path

from pdf2zh_next import (
    BasicSettings,
    OpenAISettings,
    PDFSettings,
    QwenMtSettings,
    SettingsModel,
    TranslationSettings,
)

from config import DASHSCOPE_API_KEY, LLM_TRANSLATE_MODEL

logger = logging.getLogger("paperviz.pdf2zh_config")

# Temporary working directory for translation I/O
WORK_DIR = Path(os.getenv("PDF2ZH_WORK_DIR", "/tmp/pdf2zh_next"))


def get_translate_engine_settings():
    """
    Build the translate engine settings based on environment config.

    Supports two modes via PDF2ZH_ENGINE env var:
      - "qwenmt" (default): Uses QwenMtSettings with DashScope MT API
      - "openai": Uses OpenAISettings with configurable base_url/model
    """
    engine_type = os.getenv("PDF2ZH_ENGINE", "qwenmt").lower()

    if engine_type == "openai":
        return OpenAISettings(
            openai_api_key=os.getenv("OPENAI_API_KEY", DASHSCOPE_API_KEY),
            openai_base_url=os.getenv(
                "OPENAI_BASE_URL",
                "https://dashscope.aliyuncs.com/compatible-mode/v1",
            ),
            openai_model=os.getenv("OPENAI_MODEL") or os.getenv("LLM_TRANSLATE_MODEL") or "qwen-plus",
        )

    # Default: QwenMT (DashScope dedicated machine translation)
    return QwenMtSettings(
        qwenmt_api_key=DASHSCOPE_API_KEY,
        qwenmt_model=os.getenv("QWENMT_MODEL", "qwen-mt-plus"),
    )


def build_settings(
    mode: str = "dual",
    lang_in: str = "en",
    lang_out: str = "zh-CN",
) -> SettingsModel:
    """
    Build a fully validated SettingsModel for pdf2zh_next 2.0.

    Parameters
    ----------
    mode : str
        "mono" = monolingual translated PDF only
        "dual" = bilingual side-by-side PDF only
        "both" = generate both mono and dual
    lang_in : str
        Source language code (default: "en")
    lang_out : str
        Target language code (default: "zh-CN", required by QwenMT)

    Returns
    -------
    SettingsModel
        Validated settings ready for do_translate_async_stream.
    """
    # Determine mono/dual flags
    # PDFSettings: no_mono=True means skip mono, no_dual=True means skip dual
    no_mono = mode == "dual"
    no_dual = mode == "mono"

    settings = SettingsModel(
        report_interval=0.5,
        basic=BasicSettings(
            debug=os.getenv("PDF2ZH_DEBUG", "").lower() in ("1", "true"),
        ),
        translation=TranslationSettings(
            lang_in=lang_in,
            lang_out=lang_out,
            output=str(WORK_DIR / "output"),
        ),
        pdf=PDFSettings(
            no_mono=no_mono,
            no_dual=no_dual,
            watermark_output_mode="no_watermark",
            translate_table_text=True,
        ),
        translate_engine_settings=get_translate_engine_settings(),
    )

    settings.validate_settings()
    logger.info(
        f"pdf2zh_next settings built: engine={type(settings.translate_engine_settings).__name__}, "
        f"mode={mode}, lang={lang_in}->{lang_out}"
    )
    return settings
