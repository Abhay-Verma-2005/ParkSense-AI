class ServiceError(Exception):
    """Expected failure with a safe, user-facing message."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message
