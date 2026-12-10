const { activeOrg, activeBot } = require('./org')

module.exports = async (context, req) => {
    if (req.body.action !== 'completed') return "Nothing to do here: workflow run did not complete yet"
    if (req.body.workflow_run.conclusion !== 'success') return "Nothing to do here: workflow run did not succeed"

    const releaseWorkflowRunID = req.body.workflow_run.id
    const owner = activeOrg
    const repo = 'git'
    const sender = req.body.sender.login

    const getToken = (() => {
        let token

        const get = async () => {
            const getInstallationIdForRepo = require('./get-installation-id-for-repo')
            const installationId = await getInstallationIdForRepo(context, owner, repo)
            const getInstallationAccessToken = require('./get-installation-access-token')
            return await getInstallationAccessToken(context, installationId)
        }

        return async () => token || (token = await get())
    })()

    const isAllowed = async (login) => {
        if (login === `${activeBot}[bot]`) return true
        const getCollaboratorPermissions = require('./get-collaborator-permissions')
        const token = await getToken()
        const permission = await getCollaboratorPermissions(context, token, owner, repo, login)
        return ['ADMIN', 'MAINTAIN', 'WRITE'].includes(permission.toString())
    }

    if (!await isAllowed(sender)) throw new Error(`${sender} is not allowed to do that`)

    const displayTitle = req.body.workflow_run.display_title
    const match = displayTitle?.match(new RegExp(`\\(requested in https://github\\.com/${owner}/${repo}/pull/(\\d+)#issuecomment-(\\d+)\\)$`))
    if (!match) throw new Error(`No PR comment URL in the run name '${displayTitle}'`)
    const [, prNumber, commentID] = match

    const githubApiRequest = require('./github-api-request')
    const { getIssueComment } = require('./issues')
    const comment = await getIssueComment(context, await getToken(), owner, repo, commentID)
    const needle = `The \`release-git\` workflow run [was started](https://github.com/${activeOrg}/git-for-windows-automation/actions/runs/${releaseWorkflowRunID})`
    if (!comment.body.includes(needle)) throw new Error(`Comment ${commentID} does not mention run ${releaseWorkflowRunID}`)
    if (!comment.issue_url.endsWith(`/repos/${owner}/${repo}/issues/${prNumber}`)) throw new Error(`Comment ${commentID} is not on PR ${prNumber}`)
    if (!await isAllowed(comment.user.login)) throw new Error(`${comment.user.login} is not allowed to do that`)

    const pr = await githubApiRequest(context, await getToken(), 'GET', `/repos/${owner}/${repo}/pulls/${prNumber}`)
    if (pr.state !== 'open') throw new Error(`PR ${prNumber} is not open`)
    const sha = pr.head.sha

    await githubApiRequest(context, await getToken(), 'PATCH', `/repos/${owner}/${repo}/git/refs/heads/main`, {
        sha,
        force: false // require fast-forward
    })

    return `Took care of pushing the \`main\` branch to close PR ${prNumber}`
}
