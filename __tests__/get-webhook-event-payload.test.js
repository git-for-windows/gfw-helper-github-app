import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, test, vi } from 'vitest'

const source = readFileSync(
    new URL('../get-webhook-event-payload.js', import.meta.url), 'utf8'
).replace(/^#!.*\n/, '')
const epoch = Date.parse('2026-12-08T09:00:00Z')

const runScript = async (
    base, offsets, cursors, eventOffset,
    args = ['--event-type=check_run', `--date=${new Date(epoch).toISOString()}`]
) => {
    const delivery = (id, time) => ({
        id: base + BigInt(id) <= BigInt(Number.MAX_SAFE_INTEGER)
            ? Number(base + BigInt(id)) : base + BigInt(id),
        delivered_at: new Date(epoch + time).toISOString(),
        event: 'check_run',
        action: 'completed'
    })
    const pages = offsets.map(page =>
        page.map(([id, time]) => delivery(id, time)))
    const fullEvent = { id: 9007199254740993123n }
    const request = vi.fn(async (_context, method, path) => {
        expect(method).toBe('GET')
        if (path === `/app/hook/deliveries/${base + BigInt(eventOffset)}`) {
            return fullEvent
        }
        expect(pages.length).toBeGreaterThan(0)
        return pages.shift()
    })
    const output = { log: vi.fn(), error: vi.fn() }
    const process = {
        argv: ['node', 'get-webhook-event-payload.js', ...args],
        env: {}
    }
    await runInNewContext(source, {
        console: output,
        process,
        require: path => {
            if (path === 'fs') return {
                readFileSync: () => JSON.stringify({ Values: {} })
            }
            if (path === './GitForWindowsHelper/github-api-request') {
                return async (_context, token, method, path) => {
                    expect([token, method, path]).toEqual([
                        null, 'GET',
                        '/repos/git-for-windows/git/check-runs/147281821813'
                    ])
                    return { completed_at: new Date(epoch).toISOString() }
                }
            }
            expect(path).toBe('./GitForWindowsHelper/github-api-request-as-app')
            return request
        }
    })

    expect(process.exitCode, String(output.error.mock.calls)).toBeUndefined()
    expect(pages).toEqual([])
    expect(request.mock.calls.map(call => call[2])).toEqual([
        ...cursors.map(cursor => '/app/hook/deliveries?per_page=30' +
            (cursor === undefined ? '' : `&cursor=${base + BigInt(cursor)}`)),
        `/app/hook/deliveries/${base + BigInt(eventOffset)}`
    ])
    expect(output.log).toHaveBeenCalledExactlyOnceWith(
        `id: ${base + BigInt(eventOffset)}\naction: completed\n` +
        'event: {\n  "id": 9007199254740993123\n}'
    )
}

test.each([1000n, 9007199254740993000n])(
    'seek, retry an empty page, and paginate delivery IDs based at %s',
    async base => {
        await runScript(base, [
            [[901, 900000], [600, 600000]],
            [],
            [[449, 450000], [150, 150000]],
            [[-400, -400000]]
        ], [undefined, 299, 449, 149], 150)
    }
)

test('backtrack after overshooting and a repeated page', async () => {
    await runScript(9007199254740993000n, [
        [[900, 900000], [600, 600000]],
        [[100, 100000], [-400, -400000]],
        [[100, 100000], [-400, -400000]],
        [[500, 500000], [400, 400000]],
        [[399, 399000], [200, 200000]],
        [[-400, -400000]]
    ], [undefined, 300, 300, 500, 399, 199], 200)
})

test('find check-run deliveries from a URL', async () => {
    await runScript(9007199254740993000n, [
        [[0, 0], [-400, -400000]]
    ], [undefined], 0, [
        'https://github.com/git-for-windows/git/runs/147281821813'
    ])
})
