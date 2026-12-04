import { expect, test, vi } from 'vitest'
import { createMockRequire } from './mock-require.js'

const { require } = createMockRequire()
const https = require('https')
const { httpsRequest } = require('../GitForWindowsHelper/https-request')

test('send UTF-8 JSON with the correct byte length', async () => {
    const request = { on: vi.fn(), write: vi.fn(), end: vi.fn() }
    const mockRequest = vi.spyOn(https, 'request')
    mockRequest.mockImplementation((_options, callback) => {
        callback({ statusCode: 204, headers: {}, on: vi.fn() })
        return request
    })
    const body = { ref: 'main', inputs: { message: 'Windows\u2019 launchers' } }

    try {
        await httpsRequest({}, null, 'POST', '/dispatches', body)
        expect(request.write).toHaveBeenCalledWith(JSON.stringify(body))
        expect(mockRequest.mock.calls[0][0].headers['Content-Length'])
            .toBe(Buffer.from(request.write.mock.calls[0][0], 'utf8').length)
    } finally {
        mockRequest.mockRestore()
    }
})
