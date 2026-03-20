class StorageError(Exception):
    """当相关的存储操作（如 R2 的下载或上传）失败时抛出的异常"""
    pass
