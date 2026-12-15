import { afterEach, expect, test, vi } from 'vitest'
import { createMockRequire } from './mock-require.js'

const { require, mockRequire } = createMockRequire()
const index = require('../GitForWindowsHelper/index')
const crypto = require('crypto')

process.env['GITHUB_WEBHOOK_SECRET'] = 'for-testing'

test('reject requests other than webhook payloads', async () => {
    const context = {
        log: vi.fn(),
        req: {
            method: 'GET'
        }
    }

    const expectInvalidWebhook = async (message) => {
        context.log.mockClear()
        expect(await index(context, context.req)).toBeUndefined()
        expect(context.log).toHaveBeenCalledTimes(1)
        // context.log was called with an instance of an `Error`
        expect(context.log.mock.calls[0][0].message).toEqual(message)
        expect(context.res).toEqual({
            body: `Go away, you are not a valid GitHub webhook: Error: ${message}`,
            headers: undefined,
            status: 403
        })
    }

    await expectInvalidWebhook('Unexpected method: GET')

    context.log = vi.fn()
    context.req.method = 'POST'
    context.req.headers = {
        'content-type': 'text/plain'
    }
    await expectInvalidWebhook('Unexpected content type: text/plain')

    context.req.headers['content-type'] = 'application/json'
    await expectInvalidWebhook('Missing X-Hub-Signature')

    context.req.headers['x-hub-signature-256'] = 'invalid'
    await expectInvalidWebhook('Unexpected X-Hub-Signature format: invalid')

    context.req.headers['x-hub-signature-256'] = 'sha256=incorrect'
    context.req.rawBody = '# empty'
    await expectInvalidWebhook('Incorrect X-Hub-Signature')
})

let mockGetInstallationAccessToken = vi.fn(() => 'installation-access-token')
mockRequire(
    '../GitForWindowsHelper/get-installation-access-token',
    mockGetInstallationAccessToken
)

let mockGitHubApiRequestAsApp = vi.fn()
mockRequire(
    '../GitForWindowsHelper/github-api-request-as-app',
    mockGitHubApiRequestAsApp
)

const dispatchedWorkflows = []
const snapshotCommentURL = 'https://github.com/git-for-windows/git/' +
    'pull/6468#issuecomment-6048048886'
const snapshotMergeSHA = 'b601e0ecdf258ebee673c55cbd3df7639449f1f7'
const snapshotHeadSHA = '0123456789abcdef0123456789abcdef01234567'
const snapshotTagRunURL = 'https://github.com/git-for-windows/' +
    'git-for-windows-automation/actions/runs/37695668511'
const snapshotVersion = 'v2.56.0.windows.2-3-gb601e0ecdf-20261007222622'
const snapshotCommentBody = '/snapshot\n\nThe `tag-git` workflow run ' +
    `[was started](${snapshotTagRunURL}) ` +
    `for merge commit ${snapshotMergeSHA}`
let mockGitHubApiRequest = vi.fn((
    _context, _token, method, requestPath, payload
) => {
    if (method === 'POST' && requestPath.endsWith('/comments')) return {
        id: -124,
        html_url: `new-comment-url-${payload.body}`
    }
    if (method === 'GET' && requestPath.endsWith('/comments/0')) return {
        body: `existing comment body`
    }
    if (method === 'PATCH' && requestPath.endsWith('/comments/0')) return {
        id: 0,
        html_url: `appended-comment-body-${payload.body}`
    }
    if (method === 'GET' && requestPath ===
        '/repos/git-for-windows/git/issues/comments/6048048886') return {
        body: snapshotCommentBody
    }
    if (method === 'PATCH' && requestPath ===
        '/repos/git-for-windows/git/issues/comments/6048048886') return {
        id: 6048048886,
        html_url: snapshotCommentURL
    }
    if (method === 'GET' && requestPath.endsWith('/comments/654321')) return {
        body: 'The `release-git` workflow run [was started](https://github.com/git-for-windows/git-for-windows-automation/actions/runs/54321)',
        issue_url: 'https://api.github.com/repos/git-for-windows/git/issues/765',
        user: { login: 'a-member' }
    }
    if (method === 'POST' && requestPath.endsWith('/reactions')) return {
        id: `new-reaction-${payload.content}`
    }
    if (method === 'POST' && requestPath === '/graphql') {
        if (payload.query.startsWith('query CollaboratorPermission')) return {
            data: {
                repository:{
                    collaborators: {
                        edges: [{ permission: payload.variables.collaborator === 'a-prankster' ? 'READ' : 'WRITE' }]
                    }
                }
            }
        }
    }
    let match
    if (method === 'POST' && (match = requestPath.match(/([^/]+)\/dispatches$/))) {
        dispatchedWorkflows.unshift({
            html_url: `dispatched-workflow-${match[1]}`,
            path: `.github/workflows/${match[1]}`,
            payload
        })
        // Exercise the 204 fallback path for upload-snapshot.yml
        if (match[1] !== 'upload-snapshot.yml') return {
            workflow_run_id: 12345,
            run_url: `https://api.github.com/repos/test/test/actions/runs/12345`,
            html_url: `dispatched-workflow-${match[1]}`
        }
        return {
            headers: {
                date: (new Date()).toISOString()
            }
        }
    }
    if (method === 'GET' && requestPath.indexOf('/actions/runs?') > 0) return {
        workflow_runs: dispatchedWorkflows
    }
    if (method === 'GET' && requestPath === '/user') return {
        login: 'cheers'
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/86')) return {
        head: { sha: '707a11ee' }
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/500')) return {
        head: { sha: '82e8648' }
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/74')) return {
        head: { sha: 'a7e4b90' }
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/90')) return {
        head: { sha: '265d07e' }
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/96')) return {
        head: { sha: 'b7b0dfc' }
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/115')) return {
        head: { sha: '9bc59bd' }
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/153')) return {
        head: { sha: 'b197f8f' }
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/4322')) return {
        head: { sha: 'c8edb521bdabec14b07e9142e48cab77a40ba339' }
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/6468')) return {
        head: { sha: snapshotHeadSHA },
        merge_commit_sha: snapshotMergeSHA,
        mergeable: true
    }
    if (method === 'GET' && requestPath.endsWith(`/commits/${snapshotMergeSHA}`)) return {
        parents: [{ sha: 'base' }, { sha: snapshotHeadSHA }]
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/4328')) return {
        head: { sha: 'this-will-be-rc2' }
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/4323')) return {
        head: { sha: 'dee501d15' }
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/765')) return {
        head: { sha: 'c0ffee1ab7e' }, state: 'open'
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/69')) return {
        head: { sha: '59d71150a6ee93ab954221c43ca86f8eafe68ddc'}
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/177')) return {
        head: { sha: '03bdffe5997'}
    }
    if (method === 'GET' && requestPath.endsWith('/pulls/210')) return {
        head: { sha: '9e7e7a1' }
    }
    if (method === 'GET' && requestPath ===
        '/repos/msys2/MSYS2-packages/pulls/201/files' +
        '?per_page=100&page=1') return [
        { filename: 'other/PKGBUILD', patch: '+pkgver=10.49' }
    ]
    if (method === 'GET' && requestPath ===
        '/repos/msys2/MSYS2-packages/pulls/202/files' +
        '?per_page=100&page=1') return [
        { filename: 'pcre2/PKGBUILD', patch: '+pkgver=10.48' }
    ]
    if (method === 'GET' && requestPath ===
        '/repos/msys2/MINGW-packages/pulls/203/files' +
        '?per_page=100&page=1') return [
        {
            filename: 'mingw-w64-pcre2/PKGBUILD',
            patch: '-pkgver=10.48\n+pkgver=10.49'
        }
    ]
    if (method === 'PATCH' && requestPath.endsWith('/git/refs/heads/main')) {
        if (payload.sha !== 'c0ffee1ab7e') throw new Error(`Unexpected sha: ${payload.sha}`)
        if (payload.force !== false) throw new Error(`Unexpected force value: ${payload.force}`)
        return {}
    }
    if (method === 'GET' && requestPath ===
        '/repos/git-for-windows/git-snapshots/releases/tags/prerelease-2.48.0-rc2.windows.1-472-g0c796d3013-20250128120446') {
        throw { statusCode: 404 }
    }
    if (method === 'GET' && requestPath ===
        '/repos/git-for-windows/git/compare/HEAD...0c796d3013a57e8cc894c152f0200107226e5dd1') {
        return { ahead_by: 0, behind_by: 99 }
    }
    throw new Error(`Unhandled ${method}-${requestPath}-${JSON.stringify(payload)}`)
})
mockRequire('../GitForWindowsHelper/github-api-request', mockGitHubApiRequest)

afterEach(() => {
    vi.clearAllMocks()
    dispatchedWorkflows.splice(0, dispatchedWorkflows.length) // empty the array
})

const makeContext = (body, headers) => {
    body = {
        app: {
            slug: 'gitforwindowshelper'
        },
        sender: {
            login: 'gitforwindowshelper[bot]'
        },
        ...body
    }
    const rawBody = JSON.stringify(body)
    const sha256 = crypto.createHmac('sha256', process.env['GITHUB_WEBHOOK_SECRET']).update(rawBody).digest('hex')
    return {
        log: vi.fn(),
        req: {
            body,
            headers: {
                'content-type': 'application/json',
                'x-hub-signature-256': `sha256=${sha256}`,
                ...headers || {}
            },
            method: 'POST',
            rawBody
        }
    }
}

function extend (a, ...list) {
    for (const b of list) {
        for (const key of Object.keys(b)) {
            if (Array.isArray(key[a])) a[key].push(...(Array.isArray(b[key]) ? b[key] : [ b[key] ]))
            if (a[key] !== null && a[key] instanceof Object) extend(a[key], b[key])
            else a[key] = b[key]
        }
    }
    return a
}

const testIssueComment = (comment, bodyExtra_, fn) => {
    let note = comment
    if (typeof comment === 'object') {
        note = comment.note
        comment = comment.comment
    }
    if (!fn) {
        fn = bodyExtra_
        bodyExtra_= undefined
    }
    const repo = bodyExtra_?.repository?.name || 'git'
    const number = bodyExtra_?.issue?.number || 0
    const pullOrIssues = bodyExtra_?.issue?.pull_request ? 'pull' : 'issues'
    const context = makeContext(extend({
        action: 'created',
        comment: {
            body: comment,
            html_url: `https://github.com/git-for-windows/${repo}/${pullOrIssues}/${number}`,
            id: 0,
            user: {
                login: 'statler and waldorf'
            }
        },
        installation: {
            id: 123
        },
        issue: {
            number,
            user: {
                login: 'a-member'
            }
        },
        repository: {
            name: repo,
            owner: {
                login: 'git-for-windows'
            }
        }
    }, bodyExtra_ ? bodyExtra_ : {}), {
        'x-github-event': 'issue_comment'
    })

    test(`test ${comment}${note ? ` (${note})` : ''}`, async () => {
        try {
            await fn(context)
        } catch (e) {
            context.log.mock.calls.forEach(e => console.log(e[0]))
            throw e;
        }
    })
}

testIssueComment('/hi', async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res).toEqual({
        body: 'I said hi! new-comment-url-Hi @statler and waldorf!',
        headers: undefined,
        status: undefined
    })
    expect(mockGetInstallationAccessToken).toHaveBeenCalledTimes(1)
    expect(mockGitHubApiRequestAsApp).not.toHaveBeenCalled()
    expect(mockGitHubApiRequest).toHaveBeenCalledTimes(1)
    expect(mockGitHubApiRequest.mock.calls[0].slice(1)).toEqual([
        "installation-access-token",
        "POST",
        "/repos/git-for-windows/git/issues/0/comments",
        {"body": "Hi @statler and waldorf!" }
    ])
})

let mockGetInstallationIDForRepo = vi.fn(() => 'installation-id')
mockRequire(
    '../GitForWindowsHelper/get-installation-id-for-repo',
    mockGetInstallationIDForRepo
)

let mockSearchIssues = vi.fn(() => [])
mockRequire('../GitForWindowsHelper/search', {
    searchIssues: mockSearchIssues
})

testIssueComment('/open pr', {
    issue: {
        number: 4281,
        title: '[New gnutls version] GnuTLS 3.8.0',
        body: `Released a bug-fix and enhancement release on the 3.8.x branch.[GnuTLS 3.8.0](https://lists.gnupg.org/pipermail/gnutls-help/2023-February/004816.html)

Added the security advisory.[GNUTLS-SA-2020-07-14](security-new.html#GNUTLS-SA-2020-07-14)

http://www.gnutls.org/news.html#2023-02-10`
    }
}, async (context) => {
    mockFetchHTML.mockReturnValueOnce('pkgver=3.7.0\n')
        .mockReturnValueOnce('pkgver=3.7.0\n')
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res).toEqual({
        body: `I handled /open pr: appended-comment-body-existing comment body

The MINGW workflow run [was started](dispatched-workflow-open-pr.yml)`,
        headers: undefined,
        status: undefined
    })
    expect(mockGetInstallationAccessToken).toHaveBeenCalledTimes(1)
    expect(mockGitHubApiRequestAsApp).not.toHaveBeenCalled()
    expect(dispatchedWorkflows).toHaveLength(2)
    expect(dispatchedWorkflows.map(e => e.payload.inputs)).toEqual([
        {
            package: 'mingw-w64-gnutls', version: '3.8.0',
            actor: 'statler and waldorf', upstream: 'true', issue_number: '4281',
            issue_comment_url: context.req.body.comment.html_url
        },
        {
            package: 'gnutls', version: '3.8.0',
            actor: 'statler and waldorf', upstream: 'true', issue_number: '4281',
            issue_comment_url: context.req.body.comment.html_url
        }
    ])
    expect(mockFetchHTML.mock.calls.map(c => c[0])).toEqual([
        'https://raw.githubusercontent.com/msys2/' +
            'MSYS2-packages/master/gnutls/PKGBUILD',
        'https://raw.githubusercontent.com/msys2/' +
            'MINGW-packages/master/mingw-w64-gnutls/PKGBUILD'
    ])
    expect(mockGitHubApiRequest).toHaveBeenCalled()
    const patchCalls = mockGitHubApiRequest.mock.calls.filter(c => c[2] === 'PATCH')
    expect(patchCalls).toHaveLength(2)
    const msysComment = patchCalls[0]
    expect(msysComment[3]).toEqual('/repos/git-for-windows/git/issues/comments/0')
    expect(msysComment[4]).toEqual({
        body: `existing comment body

The MSYS workflow run [was started](dispatched-workflow-open-pr.yml)`
    })
    const mingwComment = patchCalls[1]
    expect(mingwComment[3]).toEqual('/repos/git-for-windows/git/issues/comments/0')
    expect(mingwComment[4]).toEqual({
        body: `existing comment body

The MINGW workflow run [was started](dispatched-workflow-open-pr.yml)`
    })
})

for (const packageName of [
    'bash', 'heimdal', 'libcbor', 'libfido2', 'mingw-w64-pcre2'
]) {
    testIssueComment({
        comment: '/open pr', note: `${packageName} upstream`
    }, {
        issue: {
            number: 6546,
            title: `${packageName}: update to 99.0.0`,
            body: ''
        }
    }, async (context) => {
        const upstreamRepo = packageName.startsWith('mingw-w64-')
            ? 'MINGW-packages' : 'MSYS2-packages'
        await index(context, context.req)
        expect(context.res.status).toBeUndefined()
        expect(mockFetchHTML.mock.calls.map(c => c[0])).toEqual(packageName === 'bash' ? [] : [
            `https://raw.githubusercontent.com/msys2/${upstreamRepo}` +
                `/master/${packageName}/PKGBUILD`
        ])
        expect(mockSearchIssues.mock.calls.map(c => c[1])).toEqual([
            `repo:msys2/${upstreamRepo} is:pr is:open ` +
                packageName.replace(/^mingw-w64-/, '')
        ])
        expect(dispatchedWorkflows.map(e => e.payload.inputs)).toEqual([{
            package: packageName, version: '99.0.0',
            actor: 'statler and waldorf', upstream: 'true', issue_number: '6546',
            issue_comment_url: context.req.body.comment.html_url
        }])
    })
}

for (const [packageName, title] of [
    ['clang', 'clang: update to 24.0.0'],
    ['llvm', 'llvm: update to 24.0.0'],
    ['mingw-w64-clang', 'mingw-w64-clang: update to 24.0.0'],
    ['mingw-w64-llvm', 'mingw-w64-llvm: update to 24.0.0'],
    ['llvm monitor', '[New llvm version] LLVM 24.0.0']
]) {
    testIssueComment({
        comment: '/open pr', note: `${packageName} is maintained by MSYS2`
    }, {
        issue: {
            number: 6546,
            title,
            body: ''
        }
    }, async (context) => {
        await index(context, context.req)
        expect(context.res.status).toBe(500)
        expect(context.res.body).toContain(
            'LLVM updates are handled by MSYS2; /open pr is not needed.'
        )
        expect(dispatchedWorkflows).toHaveLength(0)
        expect(mockFetchHTML).not.toHaveBeenCalled()
        expect(mockSearchIssues).not.toHaveBeenCalled()
        const comments = mockGitHubApiRequest.mock.calls.filter(c =>
            c[2] === 'POST' && c[3].endsWith('/issues/6546/comments')
        )
        expect(comments.map(c => c[4].body)).toEqual([
            'LLVM updates are handled by MSYS2; /open pr is not needed.'
        ])
        const reactions = mockGitHubApiRequest.mock.calls.filter(c =>
            c[2] === 'POST' && c[3].endsWith('/reactions')
        )
        expect(reactions.map(c => c[4].content)).toEqual(['confused'])
    })
}

for (const [packageName, targets] of [
    ['curl', ['mingw-w64-curl', 'curl']],
    ['openssh', ['openssh']],
    ['innosetup', ['innosetup']]
]) {
    testIssueComment({
        comment: '/open pr', note: `${packageName} downstream`
    }, {
        issue: {
            title: `${packageName}: update to 99.0.0`,
            body: ''
        }
    }, async (context) => {
        await index(context, context.req)
        expect(context.res.status).toBeUndefined()
        expect(mockFetchHTML).not.toHaveBeenCalled()
        expect(dispatchedWorkflows.map(e => e.payload.inputs)).toEqual(
            targets.map(package_name => ({
                package: package_name, version: '99.0.0',
                actor: 'statler and waldorf',
                issue_comment_url: context.req.body.comment.html_url
            }))
        )
    })
}

testIssueComment({ comment: '/open pr', note: 'OpenSSL downstream' }, {
    issue: {
        title: '[New openssl version] OpenSSL_3_5_1',
        body: ''
    }
}, async (context) => {
    await index(context, context.req)
    expect(context.res.status).toBeUndefined()
    expect(mockFetchHTML).not.toHaveBeenCalled()
    expect(dispatchedWorkflows.map(e => e.payload.inputs)).toEqual([
        {
            package: 'mingw-w64-openssl', version: '3.5.1',
            actor: 'statler and waldorf',
            issue_comment_url: context.req.body.comment.html_url
        },
        {
            package: 'openssl', version: '3.5.1',
            actor: 'statler and waldorf',
            issue_comment_url: context.req.body.comment.html_url
        }
    ])
})

for (const version of ['3.6.1', '4.1.0', '10.0.0']) {
    testIssueComment({ comment: '/open pr', note: `OpenSSL ${version} upstream` }, {
        issue: {
            number: 6490,
            title: `[New openssl version] OpenSSL ${version}`,
            body: ''
        }
    }, async (context) => {
        mockFetchHTML.mockReturnValueOnce('pkgver=3.6.0\n')
            .mockReturnValueOnce('pkgver=3.6.0\n')
        await index(context, context.req)
        expect(context.res.status).toBeUndefined()
        expect(mockFetchHTML.mock.calls.map(c => c[0])).toEqual([
            'https://raw.githubusercontent.com/msys2/MSYS2-packages/master/openssl/PKGBUILD',
            'https://raw.githubusercontent.com/msys2/MINGW-packages/master/mingw-w64-openssl/PKGBUILD'
        ])
        expect(mockSearchIssues.mock.calls.map(c => c[1])).toEqual([
            'repo:msys2/MSYS2-packages is:pr is:open openssl',
            'repo:msys2/MINGW-packages is:pr is:open openssl'
        ])
        expect(dispatchedWorkflows.map(e => e.payload.inputs)).toEqual([
            {
                package: 'mingw-w64-openssl', version,
                actor: 'statler and waldorf', upstream: 'true', issue_number: '6490',
                issue_comment_url: context.req.body.comment.html_url
            },
            {
                package: 'openssl', version,
                actor: 'statler and waldorf', upstream: 'true', issue_number: '6490',
                issue_comment_url: context.req.body.comment.html_url
            }
        ])
    })
}

testIssueComment({ comment: '/open pr', note: 'MinGW OpenSSL upstream' }, {
    issue: {
        number: 6490,
        title: 'mingw-w64-openssl: update to v3.6.1',
        body: ''
    }
}, async (context) => {
    mockFetchHTML.mockReturnValueOnce('pkgver=3.6.0\n')
    await index(context, context.req)
    expect(context.res.status).toBeUndefined()
    expect(dispatchedWorkflows.map(e => e.payload.inputs)).toEqual([{
        package: 'mingw-w64-openssl', version: '3.6.1',
        actor: 'statler and waldorf', upstream: 'true', issue_number: '6490',
        issue_comment_url: context.req.body.comment.html_url
    }])
})

testIssueComment({ comment: '/open pr', note: 'OpenSSL MSYS already updated' }, {
    issue: {
        number: 6490,
        title: '[New openssl version] OpenSSL 3.6.1',
        body: ''
    }
}, async (context) => {
    mockFetchHTML.mockReturnValueOnce('pkgver=3.6.1\n')
        .mockReturnValueOnce('pkgver=3.6.0\n')
    await index(context, context.req)
    expect(context.res.status).toBeUndefined()
    expect(dispatchedWorkflows.map(e => e.payload.inputs.package))
        .toEqual(['mingw-w64-openssl'])
    expect(mockGitHubApiRequest.mock.calls.some(c =>
        c[2] === 'POST' && c[4]?.body?.includes('is already at 3.6.1.')
    )).toBe(true)
})

for (const packageName of ['openssl', 'mingw-w64-openssl']) {
    testIssueComment({ comment: '/open pr', note: `${packageName} unsupported train` }, {
        issue: {
            title: `${packageName}: update to 3.4.1`,
            body: ''
        }
    }, async (context) => {
        await index(context, context.req)
        expect(context.res.status).toBe(500)
        expect(context.res.body).toContain('Only OpenSSL 3.5.* updates are maintained downstream')
        expect(mockSearchIssues).not.toHaveBeenCalled()
        expect(mockFetchHTML).not.toHaveBeenCalled()
        expect(dispatchedWorkflows).toHaveLength(0)
    })
}

testIssueComment('/open pr', {
    repository: {
        name: 'msys2-runtime'
    },
    issue: {
        number: 69,
        title: 'Support OneDrive better',
        body: `This backports patches that avoid hydrating files on OneDrive _just_ to \`stat()\` them.

See also https://github.com/msys2/msys2-runtime/issues/206.`,
        pull_request: {
            html_url: 'https://github.com/git-for-windows/msys2-runtime/pull/69'
        }
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res).toEqual({
        body: `I edited the comment: appended-comment-body-existing comment body

The workflow run [was started](dispatched-workflow-open-pr.yml)`,
        headers: undefined,
        status: undefined
    })
    expect(mockGetInstallationAccessToken).toHaveBeenCalledTimes(1)
    expect(mockGitHubApiRequestAsApp).not.toHaveBeenCalled()
    expect(dispatchedWorkflows).toHaveLength(1)
    expect(dispatchedWorkflows[0].payload.inputs.package).toEqual('msys2-runtime')
    expect(dispatchedWorkflows[0].payload.inputs.version).toEqual('59d71150a6ee93ab954221c43ca86f8eafe68ddc')
    expect(mockGitHubApiRequest).toHaveBeenCalled()
    const msysComment = mockGitHubApiRequest.mock.calls[mockGitHubApiRequest.mock.calls.length - 1]
    expect(msysComment[3]).toEqual('/repos/git-for-windows/msys2-runtime/issues/comments/0')
    expect(msysComment[4]).toEqual({
        body: `existing comment body

The workflow run [was started](dispatched-workflow-open-pr.yml)`
    })
})

testIssueComment('/open pr', {
    issue: {
        number: 6447,
        title: '[New pcre2 version] PCRE2 10.49',
        body: '\nhttps://github.com/PCRE2Project/pcre2/releases/tag/pcre2-10.49'
    }
}, async (context) => {
    await index(context, context.req)
    expect(mockFetchHTML).toHaveBeenCalledTimes(2)
    expect(mockSearchIssues.mock.calls.map(c => c[1])).toEqual([
        'repo:msys2/MSYS2-packages is:pr is:open pcre2',
        'repo:msys2/MINGW-packages is:pr is:open pcre2'
    ])
    expect(dispatchedWorkflows.map(e => e.payload.inputs)).toEqual([
        {
            package: 'mingw-w64-pcre2', version: '10.49',
            actor: 'statler and waldorf', upstream: 'true', issue_number: '6447',
            issue_comment_url: context.req.body.comment.html_url
        },
        {
            package: 'pcre2', version: '10.49',
            actor: 'statler and waldorf', upstream: 'true', issue_number: '6447',
            issue_comment_url: context.req.body.comment.html_url
        }
    ])
})

testIssueComment({ comment: '/open pr', note: 'upstream already updated' }, {
    issue: {
        number: 6447,
        title: '[New pcre2 version] PCRE2 10.49',
        body: '\nhttps://github.com/PCRE2Project/pcre2/releases/tag/pcre2-10.49'
    }
}, async (context) => {
    mockFetchHTML.mockReturnValueOnce('pkgver=10.49\n')
        .mockReturnValueOnce('pkgver=10.50\n')
    await index(context, context.req)
    expect(dispatchedWorkflows).toHaveLength(0)
    expect(mockSearchIssues).not.toHaveBeenCalled()
    const urls = [
        'https://raw.githubusercontent.com/msys2/MSYS2-packages/master/' +
            'pcre2/PKGBUILD',
        'https://raw.githubusercontent.com/msys2/MINGW-packages/master/' +
            'mingw-w64-pcre2/PKGBUILD'
    ]
    expect(mockFetchHTML.mock.calls.map(c => c[0])).toEqual(urls)
    const comments = mockGitHubApiRequest.mock.calls.filter(c =>
        c[2] === 'POST' &&
        c[3] === '/repos/git-for-windows/git/issues/6447/comments'
    )
    expect(comments.map(c => c[4].body)).toEqual([
        `Upstream [pcre2](${urls[0]}) is already at 10.49.`,
        `Upstream [mingw-w64-pcre2](${urls[1]}) is already at 10.50.`
    ])
})

testIssueComment({ comment: '/open pr', note: 'upstream PR diff' }, {
    issue: {
        number: 6447,
        title: '[New pcre2 version] PCRE2 10.49',
        body: '\nhttps://github.com/PCRE2Project/pcre2/releases/tag/pcre2-10.49'
    }
}, async (context) => {
    mockSearchIssues.mockImplementationOnce(() => [
        { number: 201, title: 'Update pcre2', html_url: 'unused' },
        { number: 202, title: 'Fix pcre2 security issues', html_url: 'unused' }
    ]).mockImplementationOnce(() => [
        {
            number: 203, title: 'Refresh pcre2 recipes',
            html_url: 'https://github.com/msys2/MINGW-packages/pull/203'
        }
    ])
    await index(context, context.req)
    const packages = dispatchedWorkflows.map(e => e.payload.inputs.package)
    expect(packages).toEqual(['pcre2'])
    expect(mockSearchIssues.mock.calls.map(c => c[1])).toEqual([
        'repo:msys2/MSYS2-packages is:pr is:open pcre2',
        'repo:msys2/MINGW-packages is:pr is:open pcre2'
    ])
    const comments = mockGitHubApiRequest.mock.calls.filter(c =>
        c[2] === 'POST' &&
        c[3] === '/repos/git-for-windows/git/issues/6447/comments'
    )
    expect(comments.map(c => c[4].body)).toEqual([
        '[Upstream PR](https://github.com/msys2/MINGW-packages/pull/203) ' +
            'proposes mingw-w64-pcre2 10.49.'
    ])
})

testIssueComment('/updpkgsums', {
    issue: {
        number: 104,
        title: 'Make tig launchable from PowerShell/Command Prompt',
        body: 'Add tig.exe to /cmd/',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/MINGW-packages/pull/104'
        }
    },
    repository: {
        name: 'MINGW-packages'
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res).toEqual({
        body: `I edited the comment: appended-comment-body-existing comment body

The workflow run [was started](dispatched-workflow-updpkgsums.yml).`,
        headers: undefined,
        status: undefined
    })
    expect(mockGetInstallationAccessToken).toHaveBeenCalledTimes(1)
    expect(mockGitHubApiRequestAsApp).not.toHaveBeenCalled()
    expect(dispatchedWorkflows).toHaveLength(1)
    expect(dispatchedWorkflows.map(e => e.payload.inputs['pr-number'])).toEqual(['104'])
    expect(mockGitHubApiRequest).toHaveBeenCalled()
    const comment = mockGitHubApiRequest.mock.calls[mockGitHubApiRequest.mock.calls.length - 1]
    expect(comment[3]).toEqual('/repos/git-for-windows/MINGW-packages/issues/comments/0')
    expect(comment[4]).toEqual({
        body: `existing comment body

The workflow run [was started](dispatched-workflow-updpkgsums.yml).`
    })
})

let mockQueueCheckRun = vi.fn(() => 'check-run-id')
let mockUpdateCheckRun = vi.fn()
let mockListCheckRunsForCommit = vi.fn((
    _context, _token, _owner, _repo, rev, checkRunName
) => {
    const app = {
        slug: 'gitforwindowshelper'
    }
    if (rev === 'this-will-be-rc2') {
        const id = {
            'git-artifacts-x86_64': 8664,
            'git-artifacts-i686': 686,
            'git-artifacts-aarch64': 64
        }[checkRunName]
        const output = {
            title: 'Build Git -rc2 artifacts',
            summary: 'Build Git -rc2 artifacts from commit this-will-be-rc2 (tag-git run #987)',
            text: `For details, see [this run](https://github.com/git-for-windows/git-for-windows-automation/actions/runs/${id})`
        }
        return [{ id, status: 'completed', conclusion: 'success', output, app }]
    }
    if (rev === '0c796d3013a57e8cc894c152f0200107226e5dd1') {
        const id = {
            'git-artifacts-x86_64': 13010015190,
            'git-artifacts-i686': 13010015938,
            'git-artifacts-aarch64': 13010016895
        }[checkRunName]
        const output = {
            title: 'Build Git v2.48.0-rc2.windows.1-472-g0c796d3013-20250128120446 artifacts',
            summary: 'Build Git v2.48.0-rc2.windows.1-472-g0c796d3013-20250128120446 artifacts from commit 0c796d3013a57e8cc894c152f0200107226e5dd1 (tag-git run #13009996573)',
            text: `For details, see [this run](https://github.com/git-for-windows/git-for-windows-automation/actions/runs/${id})`
        }
        return [{ id, status: 'completed', conclusion: 'success', output }]
    }
    if (rev === 'dee501d15') {
        if (checkRunName === 'tag-git') return [{
            status: 'completed',
            conclusion: 'success',
            html_url: '<url-to-tag-git',
            output: {
                title: 'Tag Git -rc1½',
                summary: `Tag Git -rc1½ @${rev}`,
                text: 'For details, see [this run](https://github.com/' +
                    'git-for-windows/git-for-windows-automation/' +
                    'actions/runs/341).' +
                    ' Requested in [this PR comment](https://github.com/' +
                    'git-for-windows/git/pull/4323#issuecomment-1234).'
            },
            app,
        }]
        return []
    }
    if (rev === '88811') {
        if (checkRunName === 'tag-git') return [{
            conclusion: 'success',
            status: 'completed',
            output: {
                summary: 'Tag Git already-tagged @88811',
                text: 'For details, see [this run](https://github.com/x/y/actions/runs/123).\nTagged already-tagged\nDone!.'
            },
            id: 123456789
        }]
        if (checkRunName.startsWith('git-artifacts')) {
            const id = {
                'git-artifacts-x86_64': 8664,
                'git-artifacts-i686': 686,
                'git-artifacts-aarch64':64
            }[checkRunName]
            const output = {
                title: 'Build already-tagged artifacts',
                summary: 'Build Git already-tagged artifacts from commit 88811 (tag-git run #123)',
                text: `For details, see [this run](https://github.com/git-for-windows/git-for-windows-automation/actions/runs/${id})`
            }
            return [{ id, status: 'completed', conclusion: 'success', output }]
        }
    }
    if (checkRunName === 'git-artifacts-x86_64') return [{
        status: 'completed',
        conclusion: 'success',
        html_url: '<url-to-existing-x86_64-run>',
        output: {
            title: 'Build Git -rc1',
            summary: 'Build Git -rc1 from commit c8edb521bdabec14b07e9142e48cab77a40ba339 (tag-git run #4322343196)'
        }
    }]
    return []
})
mockRequire('../GitForWindowsHelper/check-runs', {
    queueCheckRun: mockQueueCheckRun,
    updateCheckRun: mockUpdateCheckRun,
    listCheckRunsForCommit: mockListCheckRunsForCommit
})

testIssueComment('/deploy', {
    issue: {
        number: 86,
        title: 'pkgconf: update to 3.8.0',
        body: 'This closes https://github.com/git-for-windows/git/issues/4281',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/MSYS2-packages/pull/86'
        }
    },
    repository: {
        name: 'MSYS2-packages',
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res).toEqual({
        body: `I edited the comment: appended-comment-body-existing comment body

The [x86_64](dispatched-workflow-build-and-deploy.yml) and the [i686](dispatched-workflow-build-and-deploy.yml) workflow runs were started.`,
        headers: undefined,
        status: undefined
    })
    expect(mockGetInstallationAccessToken).toHaveBeenCalledTimes(1)
    expect(mockGitHubApiRequestAsApp).not.toHaveBeenCalled()
    expect(mockQueueCheckRun).toHaveBeenCalledTimes(2)
    expect(mockUpdateCheckRun).toHaveBeenCalledTimes(2)
    expect(dispatchedWorkflows).toHaveLength(2)
    expect(dispatchedWorkflows.map(e => e.payload.inputs.architecture)).toEqual(['i686', 'x86_64'])
})

for (const command of ['/deploy', '/deploy mingw-w64-openssl']) {
    testIssueComment({ comment: command, note: 'OpenSSL i686 only' }, {
        issue: {
            number: 74,
            title: 'mingw-w64-openssl: update to v3.5.1',
            body: '',
            pull_request: {
                html_url: 'https://github.com/git-for-windows/MINGW-packages/pull/74'
            }
        },
        repository: { name: 'MINGW-packages' }
    }, async (context) => {
        await index(context, context.req)
        expect(context.res.status).toBeUndefined()
        expect(context.res.body).toContain('The workflow run [was started]')
        expect(mockQueueCheckRun).toHaveBeenCalledTimes(1)
        expect(mockQueueCheckRun.mock.calls[0][5]).toBe('deploy_i686')
        expect(mockUpdateCheckRun).toHaveBeenCalledTimes(1)
        expect(dispatchedWorkflows.map(e => e.payload.inputs)).toEqual([{
            package: 'mingw-w64-openssl', repo: 'MINGW-packages',
            ref: 'a7e4b90', architecture: 'i686',
            actor: 'statler and waldorf'
        }])
    })
}

for (const [command, packageName, repo, version] of [
    ['/deploy', 'openssl', 'MSYS2-packages', '3.6.1'],
    ['/deploy mingw-w64-openssl', 'mingw-w64-openssl', 'MINGW-packages', '3.6.1'],
    ['/deploy mingw-w64-openssl', 'mingw-w64-openssl', 'MINGW-packages', '4.1.0']
]) {
    testIssueComment({ comment: command, note: `${packageName} ${version} upstream-only train` }, {
        issue: {
            number: 74,
            title: `${packageName}: update to ${version}`,
            body: '',
            pull_request: {
                html_url: `https://github.com/git-for-windows/${repo}/pull/74`
            }
        },
        repository: { name: repo }
    }, async (context) => {
        await index(context, context.req)
        expect(context.res.status).toBe(500)
        expect(context.res.body).toContain('Only OpenSSL 3.5.* can be deployed downstream')
        expect(mockQueueCheckRun).not.toHaveBeenCalled()
        expect(mockUpdateCheckRun).not.toHaveBeenCalled()
        expect(dispatchedWorkflows).toHaveLength(0)
        expect(mockGitHubApiRequest.mock.calls.some(c =>
            c[2] === 'GET' && c[3].endsWith('/pulls/74')
        )).toBe(false)
    })
}

testIssueComment({ comment: '/deploy mingw-w64-openssl', note: 'unknown version' }, {
    issue: {
        number: 74,
        title: 'Rebuild OpenSSL',
        body: '',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/MINGW-packages/pull/74'
        }
    },
    repository: { name: 'MINGW-packages' }
}, async (context) => {
    await index(context, context.req)
    expect(context.res.status).toBe(500)
    expect(context.res.body).toContain('Could not guess component-update details')
    expect(mockQueueCheckRun).not.toHaveBeenCalled()
    expect(dispatchedWorkflows).toHaveLength(0)
})

for (const [command, titlePrefix] of [
    ['/deploy', ''],
    ['/deploy openssl', ''],
    ['/deploy openssl', 'i686: ']
]) {
    testIssueComment({
        comment: command,
        note: `MSYS OpenSSL i686 only${titlePrefix ? ' (prefixed title)' : ''}`
    }, {
        issue: {
            number: 74,
            title: `${titlePrefix}openssl: update to 3.5.1`,
            body: '# [New openssl version] OpenSSL_3_5_1',
            pull_request: {
                html_url: 'https://github.com/git-for-windows/MSYS2-packages/pull/74'
            }
        },
        repository: { name: 'MSYS2-packages' }
    }, async (context) => {
        await index(context, context.req)
        expect(context.res.status).toBeUndefined()
        expect(context.res.body).toContain('The workflow run [was started]')
        expect(dispatchedWorkflows.map(e => e.payload.inputs)).toEqual([{
            package: 'openssl', repo: 'MSYS2-packages',
            ref: 'a7e4b90', architecture: 'i686',
            actor: 'statler and waldorf'
        }])
        expect(mockQueueCheckRun).toHaveBeenCalledTimes(1)
        expect(mockQueueCheckRun.mock.calls[0][5]).toBe('deploy_i686')
        expect(mockUpdateCheckRun).toHaveBeenCalledTimes(1)
    })
}

for (const [command, packageName] of [
    ['/deploy', 'openssh'],
    ['/deploy', 'curl'],
    ['/deploy curl', 'curl']
]) {
    testIssueComment({ comment: command, note: `${packageName} i686 only` }, {
        issue: {
            number: 74,
            title: `${packageName}: update to 1.2.3`,
            body: '',
            pull_request: {
                html_url: 'https://github.com/git-for-windows/' +
                    'MSYS2-packages/pull/74'
            }
        },
        repository: { name: 'MSYS2-packages' }
    }, async (context) => {
        await index(context, context.req)
        expect(context.res.status).toBeUndefined()
        expect(mockQueueCheckRun.mock.calls.map(c => c[5]))
            .toEqual(['deploy_i686'])
        expect(dispatchedWorkflows.map(e => e.payload.inputs)).toEqual([{
            package: packageName, repo: 'MSYS2-packages',
            ref: 'a7e4b90', architecture: 'i686',
            actor: 'statler and waldorf'
        }])
    })
}

testIssueComment('/deploy mingw-w64-git-credential-manager', {
    issue: {
        number: 500,
        title: 'mingw-w64-git-credential-manager: update to 2.1.2',
        body: 'This closes https://github.com/git-for-windows/git/issues/4415',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/build-extra/pull/500'
        }
    },
    repository: {
        name: 'build-extra'
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res.body).toEqual(`I edited the comment: appended-comment-body-existing comment body

The workflow run [was started](dispatched-workflow-build-and-deploy.yml).`)
    expect(mockQueueCheckRun).toHaveBeenCalledTimes(1)
    expect(mockUpdateCheckRun).toHaveBeenCalledTimes(1)
    expect(dispatchedWorkflows.map(e => e.payload.inputs.architecture)).toEqual([undefined])
})

testIssueComment('/deploy mingw-w64-curl', {
    issue: {
        number: 74,
        title: 'mingw-w64-curl: update to 8.0.1',
        body: 'This closes https://github.com/git-for-windows/git/issues/4354',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/MINGW-packages/pull/74'
        }
    },
    repository: {
        name: 'MINGW-packages'
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res.body).toEqual(`I edited the comment: appended-comment-body-existing comment body

` + 'The [i686](dispatched-workflow-build-and-deploy.yml), ' +
        'the [x86_64](dispatched-workflow-build-and-deploy.yml) and ' +
        'the [arm64](dispatched-workflow-build-and-deploy.yml) ' +
        'workflow runs were started.')
    expect(mockQueueCheckRun).toHaveBeenCalledTimes(3)
    expect(mockUpdateCheckRun).toHaveBeenCalledTimes(3)
    expect(dispatchedWorkflows.map(e => e.payload.inputs.architecture))
        .toEqual(['aarch64', 'x86_64', 'i686'])
})

testIssueComment({ comment: '/deploy curl', note: 'MinGW alias' }, {
    issue: {
        number: 74,
        title: 'mingw-w64-curl: update to 8.0.1',
        body: '',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/' +
                'MINGW-packages/pull/74'
        }
    },
    repository: { name: 'MINGW-packages' }
}, async (context) => {
    await index(context, context.req)
    expect(context.res.status).toBeUndefined()
    expect(dispatchedWorkflows.map(e => e.payload.inputs.architecture))
        .toEqual(['i686', 'x86_64'])
})

testIssueComment('/deploy git-extra', {
    issue: {
        number: 210,
        title: 'git-extra: bump version',
        body: '',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/build-extra/pull/210'
        }
    },
    repository: {
        name: 'build-extra'
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res.body).toEqual(`I edited the comment: appended-comment-body-existing comment body

` + 'The [i686](dispatched-workflow-build-and-deploy.yml), ' +
        'the [x86_64](dispatched-workflow-build-and-deploy.yml) and ' +
        'the [arm64](dispatched-workflow-build-and-deploy.yml) ' +
        'workflow runs were started.')
    expect(mockQueueCheckRun).toHaveBeenCalledTimes(3)
    expect(mockUpdateCheckRun).toHaveBeenCalledTimes(3)
    expect(dispatchedWorkflows.map(e => e.payload.inputs.architecture))
        .toEqual(['aarch64', 'x86_64', 'i686'])
    expect(dispatchedWorkflows.map(e => e.payload.inputs.package))
        .toEqual(['git-extra', 'git-extra', 'git-extra'])
})

testIssueComment('/deploy msys2-runtime', {
    issue: {
        number: 90,
        title: 'msys2-runtime: avoid sharing incompatible cygheaps, take two',
        body: 'This is a companion to https://github.com/git-for-windows/msys2-runtime/pull/49.',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/MSYS2-packages/pull/90'
        }
    },
    repository: {
        name: 'MSYS2-packages'
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res.body).toEqual(`I edited the comment: appended-comment-body-existing comment body

The workflow run [was started](dispatched-workflow-build-and-deploy.yml).`)
    expect(mockQueueCheckRun).toHaveBeenCalledTimes(1)
    expect(mockUpdateCheckRun).toHaveBeenCalledTimes(1)
    expect(dispatchedWorkflows.map(e => e.payload.inputs.architecture)).toEqual(['x86_64'])
})

testIssueComment('/deploy', {
    issue: {
        number: 177,
        title: 'msys2-runtime: update to 4b3a2e08f545432b62461313082193d6df09b6b8',
        body: 'This corresponds to https://github.com/git-for-windows/msys2-runtime/pull/70',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/MSYS2-packages/pull/177'
        }
    },
    repository: {
        name: 'MSYS2-packages'
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res.body).toEqual(`I edited the comment: appended-comment-body-existing comment body

The workflow run [was started](dispatched-workflow-build-and-deploy.yml).`)
    expect(mockQueueCheckRun).toHaveBeenCalledTimes(1)
    expect(mockUpdateCheckRun).toHaveBeenCalledTimes(1)
    expect(dispatchedWorkflows.map(e => e.payload.inputs.architecture)).toEqual(['x86_64'])
    expect(dispatchedWorkflows.map(e => e.payload.inputs.package)).toEqual(['msys2-runtime'])
})

testIssueComment('/deploy msys2-runtime-3.3', {
    issue: {
        number: 96,
        title: 'add a msys2-runtime-3.3 package',
        body: 'The first step of phase 2 of the current timeline(https://github.com/git-for-windows/git/issues/4279#issue-1577622335)',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/MSYS2-packages/pull/96'
        }
    },
    repository: {
        name: 'MSYS2-packages'
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res.body).toEqual(`I edited the comment: appended-comment-body-existing comment body

The workflow run [was started](dispatched-workflow-build-and-deploy.yml).`)
    expect(mockQueueCheckRun).toHaveBeenCalledTimes(1)
    expect(mockUpdateCheckRun).toHaveBeenCalledTimes(1)
    expect(dispatchedWorkflows.map(e => e.payload.inputs.architecture)).toEqual(['i686'])
})

for (const [command, packageName, repo] of [
    ['/deploy mingw-w64-llvm', 'mingw-w64-llvm', 'MINGW-packages'],
    ['/deploy llvm', 'mingw-w64-llvm', 'MINGW-packages'],
    ['/deploy', 'mingw-w64-llvm', 'MINGW-packages'],
    ['/deploy libfido2', 'libfido2', 'MSYS2-packages'],
    ['/deploy heimdal', 'heimdal', 'MSYS2-packages'],
    ['/deploy', 'libcbor', 'MSYS2-packages'],
    ['/deploy libcbor', 'mingw-w64-libcbor', 'MINGW-packages'],
    ['/deploy', 'gnutls', 'MSYS2-packages'],
    ['/deploy gnupg', 'gnupg', 'MSYS2-packages'],
    ['/deploy libkbsa', 'libkbsa', 'MSYS2-packages'],
    ['/deploy bash', 'bash', 'MSYS2-packages']
]) {
    testIssueComment({
        comment: command, note: `${packageName} unmaintained`
    }, {
        issue: {
            number: 74,
            title: `${packageName === 'mingw-w64-llvm'
                ? 'clang' : packageName}: update to 18.1.6`,
            body: '',
            pull_request: {
                html_url: `https://github.com/git-for-windows/${repo}/pull/74`
            }
        },
        repository: { name: repo }
    }, async (context) => {
        await index(context, context.req)
        expect(context.res.status).toBe(500)
        expect(context.res.body).toContain(
            `Git for Windows does not maintain '${packageName}' downstream.`
        )
        expect(mockQueueCheckRun).not.toHaveBeenCalled()
        expect(mockUpdateCheckRun).not.toHaveBeenCalled()
        expect(dispatchedWorkflows).toHaveLength(0)
        expect(mockGitHubApiRequest.mock.calls.some(c =>
            c[2] === 'GET' && c[3].endsWith('/pulls/74')
        )).toBe(false)
        const comments = mockGitHubApiRequest.mock.calls.filter(c =>
            c[2] === 'POST' && c[3].endsWith('/issues/74/comments')
        )
        expect(comments.map(c => c[4].body)).toEqual([
            `Git for Windows does not maintain '${packageName}' downstream.`
        ])
        const reactions = mockGitHubApiRequest.mock.calls.filter(c =>
            c[2] === 'POST' && c[3].endsWith('/reactions')
        )
        expect(reactions.map(c => c[4].content)).toEqual(['confused'])
    })
}

const missingURL = 'https://raw.githubusercontent.com/git-for-windows/pacman-repo/refs/heads/x86_64/mingw-w64-ucrt-x86_64-git-lfs-3.4.0-1-any.pkg.tar.xz'
const mockDoesURLReturn404 = vi.fn(url => url === missingURL)
const mockFetchHTML = vi.fn(() => 'pkgver=10.48\n')
mockRequire('../GitForWindowsHelper/https-request', {
    doesURLReturn404: mockDoesURLReturn404,
    fetchHTML: mockFetchHTML
})

for (const [command, packageName, repo] of [
    ['/add release note', 'openssh', 'git'],
    ['/add relnote', 'libfido2', 'MSYS2-packages'],
    ['/add release note feature update', 'heimdal', 'MSYS2-packages'],
    ['/add relnote feature update', 'libcbor', 'MSYS2-packages'],
    ['/add relnote', 'openssl', 'MSYS2-packages'],
    ['/add relnote', 'mingw-w64-openssl', 'MINGW-packages'],
    ['/add relnote', 'msys2-runtime-3.3', 'MSYS2-packages'],
    ['/add relnote', 'curl', 'MSYS2-packages']
]) {
    testIssueComment({ comment: command, note: `${packageName} i686 only` }, {
        issue: { title: `${packageName}: update to 1.2.3`, body: '' },
        repository: { name: repo }
    }, async (context) => {
        await index(context, context.req)
        expect(context.res.status).toBe(500)
        expect(context.res.body)
            .toContain('Release notes are not added for i686-only builds.')
        expect(dispatchedWorkflows).toHaveLength(0)
    })
}

testIssueComment('/add relnote feature update', {
    issue: { title: 'i686: update libksba', body: '' },
    repository: { name: 'MSYS2-packages' }
}, async (context) => {
    await index(context, context.req)
    expect(context.res.status).toBe(500)
    expect(dispatchedWorkflows).toHaveLength(0)
})

testIssueComment('/add relnote feature update curl', {
    issue: { title: 'mingw-w64-curl: update to 8.23.0', body: '' },
    repository: { name: 'MINGW-packages' }
}, async (context) => {
    await index(context, context.req)
    expect(context.res.status).toBeUndefined()
    expect(dispatchedWorkflows.map(e => e.path))
        .toEqual(['.github/workflows/add-release-note.yml'])
})

testIssueComment({ comment: '/add release note', note: 'MinGW curl' }, {
    issue: {
        number: 74,
        title: 'mingw-w64-curl: update to 8.0.1',
        body: '',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/' +
                'MINGW-packages/pull/74'
        }
    },
    repository: { name: 'MINGW-packages' }
}, async (context) => {
    await index(context, context.req)
    expect(context.res.status).toBeUndefined()
    expect(dispatchedWorkflows.map(e => e.path))
        .toEqual(['.github/workflows/add-release-note.yml'])
    expect(mockDoesURLReturn404).toHaveBeenCalledTimes(4)
    expect(mockDoesURLReturn404.mock.calls.some(([url]) =>
        url.includes('/x86_64/curl-')
    )).toBe(false)
})

testIssueComment('/add relnote feature update libcbor', {
    issue: { title: 'libcbor: update to 1.2.3', body: '' },
    repository: { name: 'MINGW-packages' }
}, async (context) => {
    await index(context, context.req)
    expect(context.res.status).toBeUndefined()
    expect(dispatchedWorkflows.map(e => e.path))
        .toEqual(['.github/workflows/add-release-note.yml'])
})

testIssueComment('/add relnote bug fix a problem', {
    issue: { title: 'Fix a problem', body: '' }
}, async (context) => {
    await index(context, context.req)
    expect(context.res.status).toBeUndefined()
    expect(dispatchedWorkflows.map(e => e.path))
        .toEqual(['.github/workflows/add-release-note.yml'])
})

testIssueComment('/add release note', {
    issue: {
        number: 4281,
        labels: [{ name: 'component-update' }],
        title: '[New gnutls version] GnuTLS 3.8.0',
        body: `Released a bug-fix and enhancement release on the 3.8.x branch.[GnuTLS 3.8.0](https://lists.gnupg.org/pipermail/gnutls-help/2023-February/004816.html)

Added the security advisory.[GNUTLS-SA-2020-07-14](security-new.html#GNUTLS-SA-2020-07-14)

http://www.gnutls.org/news.html#2023-02-10`
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res).toEqual({
        body: `I edited the comment: appended-comment-body-existing comment body

The workflow run [was started](dispatched-workflow-add-release-note.yml)`,
        headers: undefined,
        status: undefined
    })
    expect(mockGetInstallationAccessToken).toHaveBeenCalledTimes(1)
    expect(mockGitHubApiRequestAsApp).not.toHaveBeenCalled()
    expect(mockDoesURLReturn404).toHaveBeenCalledTimes(5)
    expect(dispatchedWorkflows).toHaveLength(1)
    expect(dispatchedWorkflows[0].payload.inputs).toEqual({
        message: 'Comes with [GNU TLS v3.8.0](https://lists.gnupg.org/pipermail/gnutls-help/2023-February/004816.html).',
        type: 'feature'
    })
})

testIssueComment({ comment: '/add release note', note: 'missing deployment' }, {
    issue: {
        number: 4523,
        labels: [{ name: 'component-update' }],
        title: '[New git-lfs version] v3.4.0',
        body: `https://github.com/git-lfs/git-lfs/releases/tag/v3.4.0`
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res).toEqual({
        body: `The following deployment(s) are missing:

* https://raw.githubusercontent.com/git-for-windows/pacman-repo/refs/heads/x86_64/mingw-w64-ucrt-x86_64-git-lfs-3.4.0-1-any.pkg.tar.xz`,
        headers: undefined,
        status: 500
    })
    expect(mockGetInstallationAccessToken).toHaveBeenCalledTimes(1)
    expect(mockGitHubApiRequestAsApp).not.toHaveBeenCalled()
    expect(mockDoesURLReturn404).toHaveBeenCalledTimes(3)
    expect(dispatchedWorkflows).toHaveLength(0)
})

test('a completed `tag-git` run triggers `git-artifacts` runs', async () => {
    const context = makeContext({
        action: 'completed',
        check_run: {
            name: 'tag-git',
            head_sha: 'c8edb521bdabec14b07e9142e48cab77a40ba339',
            conclusion: 'success',
            details_url: 'https://url-to-tag-git/',
            output: {
                title: 'Tag Git v2.40.0-rc1.windows.1 @c8edb521bdabec14b07e9142e48cab77a40ba339',
                summary: 'Tag Git v2.40.0-rc1.windows.1 @c8edb521bdabec14b07e9142e48cab77a40ba339',
                text: 'For details, see [this run](https://github.com/git-for-windows/git-for-windows-automation/actions/runs/4322343196).\nTagged Git v2.40.0-rc1.windows.1\nDone!.'
            },
            app: {
                slug: 'gitforwindowshelper',
            },
        },
        sender: {
            login: 'ghost'
        },
        installation: {
            id: 123
        },
        repository: {
            name: 'git',
            owner: {
                login: 'git-for-windows'
            },
            full_name: 'git-for-windows/git'
        }
    }, {
        'x-github-event': 'check_run'
    })

    try {
        expect(await index(context, context.req)).toBeUndefined()
        expect(context.res).toEqual({
            body: `git-artifacts-x86_64 run already exists at <url-to-existing-x86_64-run>.
The \`git-artifacts-i686\` workflow run [was started](dispatched-workflow-git-artifacts.yml).
The \`git-artifacts-aarch64\` workflow run [was started](dispatched-workflow-git-artifacts.yml).
`,
            headers: undefined,
            status: undefined
        })
        expect(mockGitHubApiRequest).toHaveBeenCalled()
        expect(mockGitHubApiRequest.mock.calls[0].slice(1)).toEqual([
            'installation-access-token',
            'POST',
            '/repos/git-for-windows/git-for-windows-automation/actions/workflows/git-artifacts.yml/dispatches', {
                ref: 'main',
                inputs: {
                    architecture: 'i686',
                    tag_git_workflow_run_id: "4322343196"
                }
            }
        ])
    } catch (e) {
        context.log.mock.calls.forEach(e => console.log(e[0]))
        throw e;
    }
})

test('saved snapshot comments receive all cascading build links', async () => {
    const context = makeContext({
        action: 'completed',
        check_run: {
            id: 113046648194,
            name: 'tag-git',
            head_sha: snapshotMergeSHA,
            status: 'completed',
            conclusion: 'success',
            details_url: snapshotTagRunURL,
            output: {
                title: `Tag Git ${snapshotVersion} @${snapshotMergeSHA}`,
                summary: `Tag Git ${snapshotVersion} @${snapshotMergeSHA}`,
                text: `For details, see [this run](${snapshotTagRunURL}).` +
                    ' Requested in [this PR comment](' +
                    `${snapshotCommentURL}).\n` +
                    `Tagged Git ${snapshotVersion}\nDone!.`
            },
            app: {
                slug: 'gitforwindowshelper'
            }
        },
        repository: {
            name: 'git',
            owner: { login: 'git-for-windows' },
            full_name: 'git-for-windows/git'
        }
    }, { 'x-github-event': 'check_run' })

    expect(await index(context, context.req)).toBeUndefined()
    const architectures = ['x86_64', 'i686', 'aarch64']
    const links = architectures.map(architecture =>
        `The \`git-artifacts-${architecture}\` workflow run ` +
        '[was started](dispatched-workflow-git-artifacts.yml).\n'
    ).join('')
    expect(context.res).toEqual({
        body: links,
        headers: undefined,
        status: undefined
    })
    expect(dispatchedWorkflows.map(run => run.payload.inputs)).toEqual(
        architectures.slice().reverse().map(architecture => ({
            architecture,
            tag_git_workflow_run_id: '37695668511',
            pr_comment_url: snapshotCommentURL
        }))
    )
    expect(mockGitHubApiRequest).toHaveBeenCalledWith(
        expect.anything(),
        'installation-access-token',
        'PATCH',
        '/repos/git-for-windows/git/issues/comments/6048048886',
        { body: `${snapshotCommentBody}\n\n${links}` }
    )
    expect(mockGitHubApiRequest.mock.calls
        .some(([, , , requestPath]) => requestPath.startsWith('/search/'))
    ).toBe(false)
})

test.each([
    snapshotCommentURL.replace('github.com', 'example.com'),
    snapshotCommentURL.replace('git-for-windows/git', 'other/git'),
    snapshotCommentURL.replace('/git/pull/', '/other/pull/'),
    snapshotCommentURL.replace('/pull/', '/issues/'),
    snapshotCommentURL.replace('#issuecomment-', '#discussion_r'),
    snapshotCommentURL.replace('https://', 'http://')
])('rejects a recorded PR comment URL outside its namespace: %s', async url => {
    const { getGitArtifactsCommentID } = require(
        '../GitForWindowsHelper/issues'
    )
    await expect(getGitArtifactsCommentID(
        console, 'installation-access-token', 'git-for-windows', 'git', url
    )).rejects.toThrow(
        `Unexpected PR comment URL for git-for-windows/git: ${url}`
    )
    expect(mockGitHubApiRequest).not.toHaveBeenCalled()
})

testIssueComment('/snapshot', {
    comment: {
        id: 6048048886,
        html_url: snapshotCommentURL
    },
    issue: {
        number: 6468,
        pull_request: {
            html_url: 'https://github.com/git-for-windows/git/pull/6468'
        }
    }
}, async context => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res).toEqual({
        body: `I edited the comment: ${snapshotCommentURL}`,
        headers: undefined,
        status: undefined
    })
    expect(dispatchedWorkflows).toHaveLength(1)
    expect(dispatchedWorkflows[0].payload.inputs).toEqual({
        owner: 'git-for-windows',
        repo: 'git',
        rev: snapshotMergeSHA,
        snapshot: 'true',
        pr_comment_url: snapshotCommentURL
    })
    expect(mockGitHubApiRequest).toHaveBeenCalledWith(
        expect.anything(),
        'installation-access-token',
        'PATCH',
        '/repos/git-for-windows/git/issues/comments/6048048886',
        {
            body: `${snapshotCommentBody}\n\nThe \`tag-git\` workflow run ` +
                '[was started](dispatched-workflow-tag-git.yml) ' +
                `for merge commit ${snapshotMergeSHA}`
        }
    )
})

testIssueComment({ note: 'prankster PR without SHA', comment: '/snapshot' }, {
    issue: {
        number: 6468,
        user: { login: 'a-prankster' },
        pull_request: {
            html_url: 'https://github.com/git-for-windows/git/pull/6468'
        }
    }
}, async context => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res.status).toEqual(500)
    expect(dispatchedWorkflows).toHaveLength(0)
    expect(mockGitHubApiRequest).toHaveBeenCalledWith(
        expect.anything(),
        'installation-access-token',
        'POST',
        '/repos/git-for-windows/git/issues/6468/comments',
        { body: expect.stringMatching(` run \`/snapshot ${snapshotHeadSHA}\`\\.$`) }
    )
})

testIssueComment({ note: 'reviewed tip of a prankster PR', comment: `/snapshot ${snapshotHeadSHA}` }, {
    comment: { html_url: snapshotCommentURL },
    issue: {
        number: 6468,
        user: { login: 'a-prankster' },
        pull_request: {
            html_url: 'https://github.com/git-for-windows/git/pull/6468'
        }
    }
}, async context => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res.status).toBeUndefined()
    expect(dispatchedWorkflows).toHaveLength(1)
    expect(dispatchedWorkflows[0].payload.inputs.rev).toEqual(snapshotMergeSHA)
})

testIssueComment({ note: 'outdated tip of a prankster PR', comment: `/snapshot ${'f'.repeat(40)}` }, {
    issue: {
        number: 6468,
        user: { login: 'a-prankster' },
        pull_request: {
            html_url: 'https://github.com/git-for-windows/git/pull/6468'
        }
    }
}, async context => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res.status).toEqual(500)
    expect(dispatchedWorkflows).toHaveLength(0)
    expect(mockGitHubApiRequest).toHaveBeenCalledWith(
        expect.anything(),
        'installation-access-token',
        'POST',
        '/repos/git-for-windows/git/issues/6468/comments',
        { body: `The tip of PR #6468 is ${snapshotHeadSHA}, not ${'f'.repeat(40)}` }
    )
})

testIssueComment('/git-artifacts', {
    comment: {
        html_url: 'https://github.com/git-for-windows/git/' +
            'pull/4322#issuecomment-0'
    },
    issue: {
        number: 4322,
        title: 'Rebase to v2.40.0-rc1',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/git/pull/4322'
        }
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res).toEqual({
        body: `I edited the comment: appended-comment-body-existing comment body

The \`tag-git\` workflow run [was started](dispatched-workflow-tag-git.yml)`,
        headers: undefined,
        status: undefined
    })
    expect(mockGetInstallationAccessToken).toHaveBeenCalledTimes(1)
    expect(mockGitHubApiRequestAsApp).not.toHaveBeenCalled()
    expect(dispatchedWorkflows).toHaveLength(1)
    expect(dispatchedWorkflows[0].html_url).toEqual('dispatched-workflow-tag-git.yml')
    expect(dispatchedWorkflows[0].payload.inputs).toEqual({
        owner: 'git-for-windows',
        repo: 'git',
        rev: 'c8edb521bdabec14b07e9142e48cab77a40ba339',
        snapshot: 'false',
        pr_comment_url: context.req.body.comment.html_url
    })

    vi.clearAllMocks()
    dispatchedWorkflows.splice(0, dispatchedWorkflows.length) // empty the array

    // with existing `tag-git` run
    context.req.body.issue = {
        number: 4323,
        user: { login: 'a-member' },
        title: 'Rebase to v2.40.0-rc1½',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/git/pull/4323'
        }
    }
    context.req.body.comment.html_url =
        'https://github.com/git-for-windows/git/pull/4323#issuecomment-0'

    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res).toEqual({
        body: `I edited the comment: appended-comment-body-existing comment body

The \`git-artifacts-x86_64\` workflow run [was started](dispatched-workflow-git-artifacts.yml).
The \`git-artifacts-i686\` workflow run [was started](dispatched-workflow-git-artifacts.yml).
The \`git-artifacts-aarch64\` workflow run [was started](dispatched-workflow-git-artifacts.yml).
`,
        headers: undefined,
        status: undefined
    })
    expect(mockGetInstallationAccessToken).toHaveBeenCalled()
    expect(mockGitHubApiRequestAsApp).not.toHaveBeenCalled()
    expect(dispatchedWorkflows).toHaveLength(3)
    expect(dispatchedWorkflows[0].html_url).toEqual('dispatched-workflow-git-artifacts.yml')
    expect(dispatchedWorkflows[0].payload.inputs).toEqual({
        architecture: 'aarch64',
        tag_git_workflow_run_id: "341",
        pr_comment_url: context.req.body.comment.html_url
    })
    expect(dispatchedWorkflows[1].html_url).toEqual('dispatched-workflow-git-artifacts.yml')
    expect(dispatchedWorkflows[1].payload.inputs).toEqual({
        architecture: 'i686',
        tag_git_workflow_run_id: "341",
        pr_comment_url: context.req.body.comment.html_url
    })
    expect(dispatchedWorkflows[2].html_url).toEqual('dispatched-workflow-git-artifacts.yml')
    expect(dispatchedWorkflows[2].payload.inputs).toEqual({
        architecture: 'x86_64',
        tag_git_workflow_run_id: "341",
        pr_comment_url: context.req.body.comment.html_url
    })
})

testIssueComment({ note: 'PR by a prankster', comment: '/git-artifacts' }, {
    issue: {
        number: 4324,
        user: { login: 'a-prankster' },
        pull_request: {
            html_url: 'https://github.com/git-for-windows/git/pull/4324'
        }
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res.status).toEqual(500)
    expect(dispatchedWorkflows).toHaveLength(0)
    expect(mockGitHubApiRequest).toHaveBeenCalledWith(
        expect.anything(),
        'installation-access-token',
        'POST',
        '/repos/git-for-windows/git/issues/4324/comments',
        { body: expect.stringMatching(/^@a-prankster has no write permissions/) }
    )
})

testIssueComment('/release', {
    issue: {
        number: 4328,
        title: 'Rebase to v2.40.0-rc2',
        pull_request: {
            html_url: 'https://github.com/git-for-windows/git/pull/4328'
        }
    }
}, async (context) => {
    expect(await index(context, context.req)).toBeUndefined()
    expect(context.res).toEqual({
        body: `I edited the comment: appended-comment-body-existing comment body

The \`release-git\` workflow run [was started](dispatched-workflow-release-git.yml)`,
        headers: undefined,
        status: undefined
    })
    expect(mockGetInstallationAccessToken).toHaveBeenCalledTimes(1)
    expect(mockGitHubApiRequestAsApp).not.toHaveBeenCalled()
    expect(dispatchedWorkflows).toHaveLength(1)
    expect(dispatchedWorkflows[0].html_url).toEqual('dispatched-workflow-release-git.yml')
    expect(dispatchedWorkflows[0].payload.inputs).toEqual({
        git_artifacts_x86_64_workflow_run_id: "8664",
        git_artifacts_i686_workflow_run_id: "686",
        git_artifacts_aarch64_workflow_run_id: "64",
        pr_comment_url: context.req.body.comment.html_url
    })
})

test('a completed `release-git` run updates the `main` branch in git-for-windows/git', async () => {
    const context = makeContext({
        action: 'completed',
        repository: {
            full_name: 'git-for-windows/git-for-windows-automation'
        },
        sender: {
            login: 'a-member'
        },
        workflow_run: {
            id: 54321,
            display_title: 'Release Git for Windows (requested in https://github.com/git-for-windows/git/pull/765#issuecomment-654321)',
            path: '.github/workflows/release-git.yml',
            conclusion: 'success',
            event: 'workflow_dispatch',
            head_branch: 'main',
        }
    }, {
        'x-github-event': 'workflow_run'
    })

    try {
        expect(await index(context, context.req)).toBeUndefined()
        expect(context.res).toEqual({
            body: `Took care of pushing the \`main\` branch to close PR 765`,
            headers: undefined,
            status: undefined
        })
        expect(mockGitHubApiRequest).toHaveBeenCalledTimes(5)
        expect(mockGitHubApiRequest.mock.calls[4].slice(1)).toEqual([
            'installation-access-token',
            'PATCH',
            '/repos/git-for-windows/git/git/refs/heads/main', {
                sha: 'c0ffee1ab7e',
                force: false
            }
        ])
    } catch (e) {
        context.log.mock.calls.forEach(e => console.log(e[0]))
        throw e;
    }
})

test('a completed `release-git` run without PR comment URL leaves `main` alone', async () => {
    const context = makeContext({
        action: 'completed',
        repository: {
            full_name: 'git-for-windows/git-for-windows-automation'
        },
        sender: {
            login: 'a-member'
        },
        workflow_run: {
            id: 54321,
            display_title: 'Release Git for Windows',
            path: '.github/workflows/release-git.yml',
            conclusion: 'success',
            event: 'workflow_dispatch',
            head_branch: 'main',
        }
    }, {
        'x-github-event': 'workflow_run'
    })

    await index(context, context.req)
    expect(context.res.status).toBe(500)
    expect(context.res.body).toEqual(`No PR comment URL in the run name 'Release Git for Windows'`)
    expect(mockGitHubApiRequest.mock.calls.some(c => c[2] === 'PATCH')).toBe(false)
})

test('three completed artifact builds trigger an upload-snapshot', async () => {
    const context = makeContext({
        action: 'completed',
        check_run: {
            name: 'git-artifacts-aarch64',
            head_sha: '0c796d3013a57e8cc894c152f0200107226e5dd1',
            status: 'completed',
            conclusion: 'success',
            details_url: 'https://url-to-git-artifacts-aarch64/',
            output: {
                title: 'Build Git v2.48.0-rc2.windows.1-472-g0c796d3013-20250128120446 artifacts',
                summary: 'Build Git v2.48.0-rc2.windows.1-472-g0c796d3013-20250128120446 artifacts from commit 0c796d3013a57e8cc894c152f0200107226e5dd1 (tag-git run #13009996573)',
                text: 'For details, see [this run](https://github.com/git-for-windows/git-for-windows-automation/actions/runs/13010016895).'
            },
            app: {
                slug: 'gitforwindowshelper',
            },
        },
        sender: {
            login: 'ghost'
        },
        installation: {
            id: 123
        },
        repository: {
            name: 'git',
            owner: {
                login: 'git-for-windows'
            },
            full_name: 'git-for-windows/git'
        }
    }, {
        'x-github-event': 'check_run'
    })

    try {
        expect(await index(context, context.req)).toBeUndefined()
        expect(context.res).toEqual({
            body: `The 'upload-snapshot' workflow run was started at dispatched-workflow-upload-snapshot.yml (ahead by 0, behind by 99)`,
            headers: undefined,
            status: undefined
        })
        expect(mockGitHubApiRequest).toHaveBeenCalled()
        expect(mockGitHubApiRequest.mock.calls[0].slice(1)).toEqual([
            'installation-access-token',
            'GET',
            '/repos/git-for-windows/git-snapshots/releases/tags/prerelease-2.48.0-rc2.windows.1-472-g0c796d3013-20250128120446'
        ])
        expect(mockGitHubApiRequest.mock.calls[2].slice(1)).toEqual([
            'installation-access-token',
            'POST',
            '/repos/git-for-windows/git-for-windows-automation/actions/workflows/upload-snapshot.yml/dispatches', {
                ref: 'main',
                inputs: {
                    git_artifacts_aarch64_workflow_run_id: "13010016895",
                    git_artifacts_i686_workflow_run_id: "13010015938",
                    git_artifacts_x86_64_workflow_run_id: "13010015190"
                }
            }
        ])
    } catch (e) {
        context.log.mock.calls.forEach(e => console.log(e[0]))
        throw e;
    }
})

test('a `push` triggers a `tag-git` or an `upload-snapshot` run', async () => {
    const context = makeContext({
        ref: 'refs/heads/main',
        after: 'no-tag-git-yet',
        installation: {
            id: 123
        },
        repository: {
            name: 'git',
            owner: {
                login: 'git-for-windows'
            },
            full_name: 'git-for-windows/git'
        }
    }, {
        'x-github-event': 'push'
    })

    try {
        expect(await index(context, context.req)).toBeUndefined()
        expect(context.res).toEqual({
            body: `The 'tag-git' workflow run was started at dispatched-workflow-tag-git.yml`,
            headers: undefined,
            status: undefined
        })
    } catch (e) {
        context.log.mock.calls.forEach(e => console.log(e[0]))
        throw e;
    }

    context.req.body.after = '88811'
    try {
        expect(await index(context, context.req)).toBeUndefined()
        expect(dispatchedWorkflows[0].payload.inputs).toEqual({
            git_artifacts_x86_64_workflow_run_id: '8664',
            git_artifacts_i686_workflow_run_id: '686',
            git_artifacts_aarch64_workflow_run_id: '64'
        })
        expect(context.res).toEqual({
            body: `The 'upload-snapshot' workflow run was started at dispatched-workflow-upload-snapshot.yml`,
            headers: undefined,
            status: undefined
        })
    } catch (e) {
        context.log.mock.calls.forEach(e => console.log(e[0]))
        throw e;
    }
})
