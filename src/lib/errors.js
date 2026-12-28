export class ApiError extends Error {
  constructor(status, code, message, fields, headers) {
    super(message)
    this.status = status
    this.code = code
    this.fields = fields
    this.headers = headers
  }
}
export const unauthorized = () => new ApiError(401, 'AUTH_REQUIRED', 'Please sign in.')
export const forbidden = () => new ApiError(403, 'FORBIDDEN', 'This action is not available to your account.')
export const unavailable = () => new ApiError(503, 'SERVICE_UNAVAILABLE', 'Service temporarily unavailable. Please try again.')
export const notFound = () => new ApiError(404, 'NOT_FOUND', 'Resource not found.')
