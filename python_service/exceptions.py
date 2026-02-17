"""
PaperViz Translation Service — Custom Exceptions
"""


class TranslationError(Exception):
    """Base exception for all translation-related errors. Retryable."""
    pass


class FileValidationError(TranslationError):
    """File fails validation checks (size, MIME, page count). NOT retryable."""
    pass


class StorageError(TranslationError):
    """R2 / S3 storage operation failed. Retryable."""
    pass
