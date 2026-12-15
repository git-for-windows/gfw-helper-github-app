const { activeOrg } = require('./org')

module.exports = async (context, req) => {
    const command = req.body.comment.body
    const owner = req.body.repository.owner.login
    const repo = req.body.repository.name
    const issueNumber = req.body.issue.number
    const commenter = req.body.comment.user.login
    let commentId = req.body.comment.id
    let commentURL = req.body.comment.html_url

    context.log(`Looking at command '${command}' (${typeof command})`)

    if (command === '/hi') {
        const comment = `Hi @${commenter}!`

        const getInstallationAccessToken = require('./get-installation-access-token')
        const token = await getInstallationAccessToken(context, req.body.installation.id)

        const { addIssueComment } = require('./issues')
        const answer = await addIssueComment(context, token, owner, repo, issueNumber, comment)

        return `I said hi! ${answer.html_url}`
    }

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

    const hasWritePermission = async login => {
        const getCollaboratorPermissions = require('./get-collaborator-permissions')
        const token = await getToken()
        const permission = await getCollaboratorPermissions(context, token, owner, repo, login)
        return ['ADMIN', 'MAINTAIN', 'WRITE'].includes(permission.toString())
    }

    const checkPermissions = async () => {
        if (!await hasWritePermission(commenter)) throw new Error(`@${commenter} has no permissions to do that`)
    }

    const react = async (reaction) => {
        const { createReactionForIssueComment } = require('./issues')
        await createReactionForIssueComment(console, await getToken(), owner, repo, commentId, reaction)
    }

    const thumbsUp = async () => react('+1')

    const refuse = async message => {
        const { addIssueComment } = require('./issues')
        await addIssueComment(
            context, await getToken(), owner, repo, issueNumber, message
        )
        throw new Error(message)
    }

    // Builds run the PR's code in jobs that have access to secrets
    const checkPRAuthorPermissions = async (headSHA) => {
        const author = req.body.issue.user.login
        if (!await hasWritePermission(author)) await refuse(
            `@${author} has no write permissions in ${owner}/${repo}, ` +
            `therefore I will not build this PR. Please open a PR with ` +
            `the reviewed commits yourself and run \`${command}\` there.` +
            (headSHA
                ? ` Alternatively, review the PR up to and including its tip and then run \`/snapshot ${headSHA}\`.`
                : '')
        )
    }

    try {
        if (command === '/open pr') {
            if (owner !== activeOrg || !['git', 'msys2-runtime'].includes(repo)) return `Ignoring ${command} in unexpected repo: ${commentURL}`

            await checkPermissions()

            const {
                guessComponentUpdateDetails, packageNeedsBothMSYSAndMINGW,
                isMSYSPackage, isPackageMaintained
            } = require('./component-updates')
            const { getPRCommitSHA } = require('./issues')
            const { package_name, version } = repo === 'msys2-runtime'
                ? {
                    package_name: repo,
                    version: await getPRCommitSHA(context, await getToken(), owner, repo, issueNumber)
                }
                : guessComponentUpdateDetails(req.body.issue.title, req.body.issue.body)

            if (package_name === 'mingw-w64-llvm') {
                await refuse(
                    'LLVM updates are handled by MSYS2; /open pr is not needed.'
                )
            }

            const isOpenSSL = package_name.replace(/^mingw-w64-/, '') === 'openssl'
            if (isOpenSSL && version.localeCompare('3.5.0', undefined, { numeric: true }) < 0) {
                throw new Error('Only OpenSSL 3.5.* updates are maintained downstream; /open pr routes newer release trains to upstream MSYS2 and refuses older versions.')
            }

            await thumbsUp()

            const upstream = package_name !== 'innosetup' &&
                (!isPackageMaintained(package_name) ||
                    (isOpenSSL && !version.startsWith('3.5.')))
            const openPR = async (package_name, packageType) => {
                const upstreamRepo = isMSYSPackage(package_name)
                    ? 'MSYS2-packages' : 'MINGW-packages'
                // Bash's pkgver is computed; open-pr.yml checks its version.
                if (upstream && package_name !== 'bash') {
                    const url = 'https://raw.githubusercontent.com/msys2/' +
                        `${upstreamRepo}/master/${package_name}/PKGBUILD`
                    const { fetchHTML } = require('./https-request')
                    const upstreamVersion = (await fetchHTML(url))
                        .match(/^pkgver=(\S+)/m)?.[1]
                    if (!upstreamVersion) {
                        throw new Error(`No pkgver for ${package_name}`)
                    }
                    if (upstreamVersion.localeCompare(
                        version, undefined, { numeric: true }
                    ) >= 0) {
                        const { addIssueComment } = require('./issues')
                        const comment = await addIssueComment(
                            context, await getToken(), owner, repo, issueNumber,
                            `Upstream [${package_name}](${url}) ` +
                                `is already at ${upstreamVersion}.`
                        )
                        commentURL = comment.html_url
                        return
                    }
                }
                const { searchIssues } = require('./search')
                const prTitle = `${package_name}: update to ${version}`
                const upstreamName = package_name.replace(/^mingw-w64-/, '')
                const searchTerms = upstream
                    ? `repo:msys2/${upstreamRepo} is:pr is:open ${upstreamName}`
                    : `org:${activeOrg} is:pr "${prTitle}" in:title`
                const items = await searchIssues(context, searchTerms)
                const alreadyOpenedPR = upstream
                    ? [] : items.filter(e => e.title === prTitle)
                if (upstream) {
                    const githubApiRequest = require('./github-api-request')
                    const prefix = `/repos/msys2/${upstreamRepo}/pulls`
                    const pkgbuild = `${package_name}/PKGBUILD`
                    for (const item of items) {
                        const path = `${prefix}/${item.number}/files`
                        for (let page = 1; ; page++) {
                            const files = await githubApiRequest(
                                context, null, 'GET',
                                `${path}?per_page=100&page=${page}`
                            )
                            const file = files.find(f =>
                                f.filename === pkgbuild
                            )
                            if (file) {
                                if (!file.patch) {
                                    throw new Error(
                                        `Missing patch in ${item.html_url}`
                                    )
                                }
                                if (file.patch.split('\n').some(line =>
                                    line.startsWith('+') &&
                                    !line.startsWith('+++') &&
                                    line.includes(version)
                                )) {
                                    alreadyOpenedPR.push(item)
                                }
                                break
                            }
                            if (files.length < 100) break
                        }
                        if (alreadyOpenedPR.length) break
                    }
                }

                const { appendToIssueComment } = require('./issues');
                if (alreadyOpenedPR.length > 0) {
                    if (upstream) {
                        const { addIssueComment } = require('./issues')
                        const comment = await addIssueComment(
                            context, await getToken(), owner, repo, issueNumber,
                            `[Upstream PR](${alreadyOpenedPR[0].html_url}) ` +
                                `proposes ${package_name} ${version}.`
                        )
                        commentURL = comment.html_url
                        return
                    }
                    ({ html_url: commentURL, id: commentId } =
                      await appendToIssueComment(
                          context,
                          await getToken(),
                          owner,
                          repo,
                          commentId,
                          `${
                              packageType ? `${packageType} ` : ""
                          }PR [already exists](${alreadyOpenedPR[0].html_url})`
                      ));
                    return
                }

                const triggerWorkflowDispatch = require('./trigger-workflow-dispatch')
                const inputs = {
                    package: package_name, version, actor: commenter,
                    issue_comment_url: req.body.comment.html_url
                }
                if (upstream) {
                    inputs.upstream = 'true'
                    inputs.issue_number = String(issueNumber)
                }
                const answer = await triggerWorkflowDispatch(
                    context,
                    await getToken(),
                    activeOrg,
                    'git-for-windows-automation',
                    'open-pr.yml',
                    'main', inputs
                );
                ({ html_url: commentURL, id: commentId } = await appendToIssueComment(context, await getToken(), owner, repo, commentId, `The${packageType ? ` ${packageType}` : ''} workflow run [was started](${answer.html_url})`))
            }
            if (!packageNeedsBothMSYSAndMINGW(package_name)) {
                await openPR(package_name)
            } else {
                await openPR(package_name, 'MSYS')
                await openPR(`mingw-w64-${package_name}`, 'MINGW')
            }
            return upstream
                ? `I handled ${command}: ${commentURL}`
                : `I edited the comment: ${commentURL}`
        }

        if (command === '/updpkgsums') {
            if (owner !== activeOrg
             || !req.body.issue.pull_request
             || !['build-extra', 'MINGW-packages', 'MSYS2-packages'].includes(repo)) {
                return `Ignoring ${command} in unexpected repo: ${commentURL}`
            }

            await checkPermissions()
            await thumbsUp()

            const triggerWorkflowDispatch = require('./trigger-workflow-dispatch')
            const answer = await triggerWorkflowDispatch(
                context,
                await getToken(),
                activeOrg,
                'git-for-windows-automation',
                'updpkgsums.yml',
                'main', {
                    repo,
                    'pr-number': '' + issueNumber,
                    actor: commenter
                }
            );
            const { appendToIssueComment } = require('./issues');
            ({ html_url: commentURL } = await appendToIssueComment(context, await getToken(), owner, repo, commentId, `The workflow run [was started](${answer.html_url}).`))

            return `I edited the comment: ${commentURL}`
        }

        const deployMatch = command.match(/^\/deploy(\s+(\S+)\s*)?$/)
        if (deployMatch) {
            if (owner !== activeOrg
             || !req.body.issue.pull_request
             || !['build-extra', 'MINGW-packages', 'MSYS2-packages'].includes(repo)) {
                return `Ignoring ${command} in unexpected repo: ${commentURL}`
            }

            await checkPermissions()

            const {
                guessComponentUpdateDetails, isMSYSPackage,
                buildsAllArchitecturesInOneRun, isPackageMaintained,
                is32BitOnlyPackage
            } = require('./component-updates')
            const { package_name } = deployMatch[2]
                ? { package_name: deployMatch[2] }
                : guessComponentUpdateDetails(req.body.issue.title, req.body.issue.body)

            const buildPackage = repo !== 'MSYS2-packages' &&
                package_name !== 'git-for-windows-keyring' &&
                isMSYSPackage(package_name)
                ? `mingw-w64-${package_name}` : package_name
            if (!isPackageMaintained(buildPackage)) {
                await refuse(
                    `Git for Windows does not maintain '${buildPackage}' ` +
                    'downstream.'
                )
            }

            const isOpenSSL = package_name.replace(/^mingw-w64-/, '') === 'openssl'
            if (isOpenSSL) {
                const { version } = guessComponentUpdateDetails(req.body.issue.title, req.body.issue.body)
                if (!version.startsWith('3.5.')) {
                    throw new Error('Only OpenSSL 3.5.* can be deployed downstream; newer OpenSSL updates belong in upstream MSYS2.')
                }
            }

            // The commit hash of the tip commit is sadly not part of the
            // "comment.created" webhook's payload. Therefore, we have to get it
            // "by hand"
            const { getPRCommitSHA } = require('./issues')
            const ref = await getPRCommitSHA(console, await getToken(), owner, repo, issueNumber)

            await thumbsUp()

            const { queueCheckRun, updateCheckRun } = require('./check-runs')
            const triggerWorkflowDispatch = require('./trigger-workflow-dispatch')
            const triggerBuild = async (architecture) =>
                await triggerWorkflowDispatch(
                    context,
                    await getToken(),
                    activeOrg,
                    'git-for-windows-automation',
                    'build-and-deploy.yml',
                    'main', {
                        package: package_name,
                        repo,
                        ref,
                        architecture,
                        actor: commenter
                    }
                )

            const { appendToIssueComment } = require('./issues')
            const appendToComment = async (text) =>
                await appendToIssueComment(
                    context,
                    await getToken(),
                    owner,
                    repo,
                    commentId,
                    text
                )

            const toTrigger = []
            if (is32BitOnlyPackage(buildPackage)) {
                toTrigger.push(
                    { architecture: 'i686' }
                )
            } else if (isMSYSPackage(package_name)) {
                if (!req.body.issue.title.startsWith('i686:')) {
                    toTrigger.push(
                        { architecture: 'x86_64' }
                    )
                }

                if (package_name !== 'msys2-runtime' &&
                    package_name !== 'bash') {
                    toTrigger.push(
                        { architecture: 'i686' }
                    )
                }
            } else if (buildsAllArchitecturesInOneRun(package_name)) {
                // A single run builds every architecture (including
                // `clangarm64`) for these packages; see the predicate's
                // definition for details.
                toTrigger.push(
                    { displayArchitecture: 'i686/x86_64/arm64' }
                )
            } else {
                toTrigger.push(
                    { architecture: 'i686' },
                    { architecture: 'x86_64' },
                    { architecture: 'aarch64', displayArchitecture: 'arm64' }
                )
            }

            for (const e of toTrigger) {
                const deployLabel = e.architecture ? `deploy_${e.architecture}` : 'deploy'
                e.id = await queueCheckRun(
                    context,
                    await getToken(),
                    activeOrg,
                    repo,
                    ref,
                    deployLabel,
                    `Build and deploy ${package_name}`,
                    `Deploying ${package_name}`
                )
            }

            for (const e of toTrigger) {
                e.answer = await triggerBuild(e.architecture)
            }

            const answer = await appendToComment(
                toTrigger.length === 1
                    ? `The workflow run [was started](${toTrigger[0].answer.html_url}).`
                    : `${toTrigger.map((e, index) => {
                        return `${
                            index === 0 ? 'The' : index === toTrigger.length - 1 ? ' and the' : ', the'
                        } [${
                            e.displayArchitecture || e.architecture
                        }](${
                            e.answer.html_url
                        })`
                    }).join('')} workflow runs were started.`
            )

            for (const e of toTrigger) {
                await updateCheckRun(
                    context,
                    await getToken(),
                    activeOrg,
                    repo,
                    e.id, {
                        details_url: e.answer.html_url
                    }
                )
            }

            return `I edited the comment: ${answer.html_url}`
        }

        const snapshotMatch = command.match(/^\/snapshot(?: ([0-9a-f]{40}))?$/)
        if (snapshotMatch) {
            if (owner !== activeOrg
             || repo !== 'git'
             || !req.body.issue.pull_request
            ) {
                return `Ignoring ${command} in unexpected repo: ${commentURL}`
            }

            await checkPermissions()

            const githubApiRequest = require('./github-api-request')
            const pr = await githubApiRequest(
                context,
                await getToken(),
                'GET',
                `/repos/${owner}/${repo}/pulls/${issueNumber}`
            )
            const rev = pr.merge_commit_sha
            if (!rev || pr.mergeable === false) {
                throw new Error(`PR #${issueNumber} is not mergeable`)
            }

            // The commenter vouches for this PR tip
            const reviewedSHA = snapshotMatch[1]
            if (!reviewedSHA) await checkPRAuthorPermissions(pr.head.sha)
            else {
                if (pr.head.sha !== reviewedSHA) {
                    await refuse(`The tip of PR #${issueNumber} is ${pr.head.sha}, not ${reviewedSHA}`)
                }
                // The merge commit might not yet reflect the latest push
                const merge = await githubApiRequest(
                    context,
                    await getToken(),
                    'GET',
                    `/repos/${owner}/${repo}/commits/${rev}`
                )
                if (merge.parents?.[1]?.sha !== reviewedSHA) {
                    await refuse(`The merge commit ${rev} does not merge ${reviewedSHA}; please try again later`)
                }
            }
            await thumbsUp()

            const { queueCheckRun, updateCheckRun } = require('./check-runs')
            const tagGitCheckRunTitle = `Snapshot @${rev}`
            const tagGitCheckRunId = await queueCheckRun(
                context,
                await getToken(),
                owner,
                repo,
                rev,
                'tag-git',
                tagGitCheckRunTitle,
                tagGitCheckRunTitle
            )

            try {
                const triggerWorkflowDispatch = require('./trigger-workflow-dispatch')
                const answer = await triggerWorkflowDispatch(
                    context,
                    await getToken(),
                    activeOrg,
                    'git-for-windows-automation',
                    'tag-git.yml',
                    'main', {
                        rev,
                        owner,
                        repo,
                        snapshot: 'true',
                        pr_comment_url: commentURL
                    }
                )

                const { appendToIssueComment } = require('./issues')
                const answer2 = await appendToIssueComment(
                    context,
                    await getToken(),
                    owner,
                    repo,
                    commentId,
                    `The \`tag-git\` workflow run [was started](${answer.html_url}) for merge commit ${rev}`
                )
                return `I edited the comment: ${answer2.html_url}`
            } catch (e) {
                await updateCheckRun(
                    context,
                    await getToken(),
                    owner,
                    repo,
                    tagGitCheckRunId, {
                        status: 'completed',
                        conclusion: 'failure',
                        output: {
                            title: tagGitCheckRunTitle,
                            summary: tagGitCheckRunTitle,
                            text: e.message || JSON.stringify(e, null, 2)
                        }
                    }
                )
                throw e
            }
        }

        if (command === '/git-artifacts') {
            if (owner !== activeOrg
             || repo !== 'git'
             || !req.body.issue.pull_request
            ) {
                return `Ignoring ${command} in unexpected repo: ${commentURL}`
            }

            await checkPermissions()
            await checkPRAuthorPermissions()
            await thumbsUp()

            const { getPRCommitSHA } = require('./issues')
            const rev = await getPRCommitSHA(context, await getToken(), owner, repo, issueNumber)

            const { listCheckRunsForCommit, queueCheckRun, updateCheckRun } = require('./check-runs')
            const runs = await listCheckRunsForCommit(
                context,
                await getToken(owner, repo),
                owner,
                repo,
                rev,
                'tag-git'
            )
            const latest = runs
                .filter(run => run.app?.slug === 'gitforwindowshelper')
                .sort((a, b) => a.id - b.id)
                .pop()
            if (latest && latest.status === 'completed' && latest.conclusion === 'success') {
                // There is already a `tag-git` workflow run; Trigger the `git-artifacts` runs directly
                if (!latest.head_sha) latest.head_sha = rev
                const { triggerGitArtifactsRuns } = require('./cascading-runs')
                const res = await triggerGitArtifactsRuns(
                    context, owner, repo, latest, commentURL
                )

                const { appendToIssueComment } = require('./issues')
                const answer2 = await appendToIssueComment(
                    context,
                    await getToken(),
                    owner,
                    repo,
                    commentId,
                    res
                )
                return `I edited the comment: ${answer2.html_url}`
            }

            const tagGitCheckRunTitle = `Tag Git @${rev}`
            const tagGitCheckRunId = await queueCheckRun(
                context,
                await getToken(),
                owner,
                repo,
                rev,
                'tag-git',
                tagGitCheckRunTitle,
                tagGitCheckRunTitle
            )

            try {
                const triggerWorkflowDispatch = require('./trigger-workflow-dispatch')
                const answer = await triggerWorkflowDispatch(
                    context,
                    await getToken(),
                    activeOrg,
                    'git-for-windows-automation',
                    'tag-git.yml',
                    'main', {
                        rev,
                        owner,
                        repo,
                        snapshot: 'false',
                        pr_comment_url: commentURL
                    }
                )

                const { appendToIssueComment } = require('./issues')
                const answer2 = await appendToIssueComment(
                    context,
                    await getToken(),
                    owner,
                    repo,
                    commentId,
                    `The \`tag-git\` workflow run [was started](${answer.html_url})`
                )
                return `I edited the comment: ${answer2.html_url}`
            } catch (e) {
                await updateCheckRun(
                    context,
                    await getToken(),
                    owner,
                    repo,
                    tagGitCheckRunId, {
                        status: 'completed',
                        conclusion: 'failure',
                        output: {
                            title: tagGitCheckRunTitle,
                            summary: tagGitCheckRunTitle,
                            text: e.message || JSON.stringify(e, null, 2)
                        }
                    }
                )
                throw e
            }
        }

        if (command === '/release') {
            if (owner !== 'git-for-windows'
              || repo !== 'git'
              || !req.body.issue.pull_request
            ) {
                return `Ignoring ${command} in unexpected repo: ${commentURL}`
            }

            await checkPermissions()
            await thumbsUp()

            // Find the `git-artifacts` runs' IDs
            const { getPRCommitSHA } = require('./issues')
            const commitSHA = await getPRCommitSHA(context, await getToken(), owner, repo, issueNumber)

            const { listCheckRunsForCommit, queueCheckRun, updateCheckRun } = require('./check-runs')
            const checkRunTitle = `Publish Git for Windows @${commitSHA}`
            const checkRunSummary = `Downloading the Git artifacts from the 'git-artifacts' runs and publishing them as a new GitHub Release at ${owner}/${repo}`
            const releaseCheckRunId = await queueCheckRun(
                context,
                await getToken(),
                activeOrg,
                repo,
                commitSHA,
                'github-release',
                checkRunTitle,
                checkRunSummary
            )

            try {
                let gitVersion
                let tagGitWorkflowRunID
                const workFlowRunIDs = {}
                for (const architecture of ['x86_64', 'i686', 'aarch64']) {
                    const workflowName = `git-artifacts-${architecture}`
                    const runs = await listCheckRunsForCommit(
                        context,
                        await getToken(owner, repo),
                        owner,
                        repo,
                        commitSHA,
                        workflowName
                    )
                    const latest = runs
                        .filter(run => run.app?.slug === 'gitforwindowshelper' && run.output.summary.indexOf(` from commit ${commitSHA} ` > 0))
                        .sort((a, b) => a.id - b.id)
                        .pop()
                    if (latest) {
                        if (latest.status !== 'completed' || latest.conclusion !== 'success') {
                            throw new Error(`The '${workflowName}}' run at ${latest.html_url} did not succeed.`)
                        }

                        const match = latest.output.text.match(/For details, see \[this run\]\(https:\/\/github.com\/([^/]+)\/([^/]+)\/actions\/runs\/(\d+)\)/)
                        if (!match) throw new Error(`Unhandled 'text' attribute of git-artifacts run ${latest.id}: ${latest.url}`)
                        const owner = match[1]
                        const repo = match[2]
                        workFlowRunIDs[architecture] = match[3]
                        if (owner !== activeOrg || repo !== 'git-for-windows-automation') {
                            throw new Error(`Unexpected repository ${owner}/${repo} for git-artifacts run ${latest.id}: ${latest.url}`)
                        }

                        const gitVersionMatch = latest.output.summary.match(/^Build Git (\S+) artifacts from commit (\S+) \(tag-git run #(\d+)\)$/)
                        if (!gitVersionMatch) throw new Error(`Could not parse summary '${latest.output.summary}' of run ${latest.id}`)
                        if (!gitVersion) gitVersion = gitVersionMatch[1]
                        else if (gitVersion !== gitVersionMatch[1]) throw new Error(`The 'git-artifacts' runs disagree on the Git version`)
                        if (!tagGitWorkflowRunID) tagGitWorkflowRunID = gitVersionMatch[3]
                        else if (tagGitWorkflowRunID !== gitVersionMatch[3]) throw new Error(`The 'git-artifacts' runs are based on different 'tag-git' runs`)
                    } else {
                        throw new Error(`The '${workflowName}' run was not found`)
                    }
                }

                await updateCheckRun(
                    context,
                    await getToken(),
                    owner,
                    repo,
                    releaseCheckRunId, {
                        output: {
                            title: `Publish ${gitVersion} for @${commitSHA}`,
                            summary: `Downloading the Git artifacts from ${workFlowRunIDs['x86_64']}, ${workFlowRunIDs['i686']} and ${workFlowRunIDs['aarch64']} and publishing them as a new GitHub Release at ${owner}/${repo}`
                        }
                    }
                )

                const triggerWorkflowDispatch = require('./trigger-workflow-dispatch')
                const answer = await triggerWorkflowDispatch(
                    context,
                    await getToken(),
                    activeOrg,
                    'git-for-windows-automation',
                    'release-git.yml',
                    'main', {
                        git_artifacts_x86_64_workflow_run_id: workFlowRunIDs['x86_64'],
                        git_artifacts_i686_workflow_run_id: workFlowRunIDs['i686'],
                        git_artifacts_aarch64_workflow_run_id: workFlowRunIDs['aarch64'],
                        pr_comment_url: commentURL
                    }
                )

                const { appendToIssueComment } = require('./issues')
                const answer2 = await appendToIssueComment(context, await getToken(), owner, repo, commentId, `The \`release-git\` workflow run [was started](${answer.html_url})`)
                return `I edited the comment: ${answer2.html_url}`
            } catch (e) {
                await updateCheckRun(
                    context,
                    await getToken(),
                    owner,
                    repo,
                    releaseCheckRunId, {
                        status: 'completed',
                        conclusion: 'failure',
                        output: {
                            title: checkRunTitle,
                            summary: checkRunSummary,
                            text: e.message || JSON.stringify(e, null, 2)
                        }
                    }
                )
                throw e
            }
        }

        const relNotesMatch = command.match(/^\/add (relnote|release ?note)(\s+(blurb|feature|bug)\s+([^]*))?$/i)
        if (relNotesMatch) {
            if (owner !== activeOrg
             || !['git', 'build-extra', 'MINGW-packages', 'MSYS2-packages'].includes(repo)) {
                return `Ignoring ${command} in unexpected repo: ${commentURL}`
            }

            await checkPermissions()

            const {
                guessComponentUpdateDetails
            } = require('./component-updates')
            let package_name
            try {
                ({ package_name } = guessComponentUpdateDetails(
                    req.body.issue.title, req.body.issue.body
                ))
            } catch {
                // Manual release notes can be written for non-package issues.
            }
            if (req.body.issue.title.startsWith('i686:') || [
                'msys2-runtime-3.3', 'openssl', 'mingw-w64-openssl',
                'openssh', 'libfido2', 'heimdal'
            ].includes(package_name) ||
                (package_name === 'libcbor' &&
                    ['git', 'MSYS2-packages'].includes(repo)) ||
                (repo === 'MSYS2-packages' && package_name === 'curl')) {
                throw new Error(
                    'Release notes are not added for i686-only builds.'
                )
            }

            const { appendToIssueComment } = require('./issues')
            let [ , , , type, message ] = relNotesMatch
            if (!type) {
                const { guessReleaseNotes, getMissingDeployments } = require('./component-updates');
                let package_name, version
                ({ type, message, package: package_name, version } = await guessReleaseNotes(context, req.body.issue))
                const missingDeployments = await getMissingDeployments(package_name, version)
                if (missingDeployments.length > 0) {
                    const message = `The following deployment(s) are missing:\n\n* ${missingDeployments.join('\n* ')}`
                    await appendToIssueComment(context, await getToken(), owner, repo, commentId, message)
                    throw new Error(message)
                }
            }

            await thumbsUp()

            const triggerWorkflowDispatch = require('./trigger-workflow-dispatch')
            const answer = await triggerWorkflowDispatch(
                context,
                await getToken(),
                activeOrg,
                'build-extra',
                'add-release-note.yml',
                'main', {
                    type,
                    message
                }
            )
            const answer2 = await appendToIssueComment(context, await getToken(), owner, repo, commentId, `The workflow run [was started](${answer.html_url})`)
            return `I edited the comment: ${answer2.html_url}`
        }

        if (command === '/synchronize-sdks' || command === '/sync') {
            if (owner !== 'git-for-windows') {
                return `Ignoring ${command} in unexpected repo: ${commentURL}`
            }

            await checkPermissions()

            await thumbsUp()

            const triggerWorkflowDispatch = require('./trigger-workflow-dispatch')
            const triggerSync = async (sdkRepo) =>
                await triggerWorkflowDispatch(
                    context,
                    await getToken('git-for-windows', sdkRepo),
                    'git-for-windows',
                    sdkRepo,
                    'sync.yml',
                    'main'
                )

            const { appendToIssueComment } = require('./issues')
            const appendToComment = async (text) =>
                await appendToIssueComment(
                    context,
                    await getToken(),
                    owner,
                    repo,
                    commentId,
                    text
                )

            for (const architecture of ['aarch64', 'x86_64', 'i686']) {
                const sdkRepo = {
                    aarch64: 'git-sdk-arm64',
                    x86_64: 'git-sdk-64',
                    i686: 'git-sdk-32'
                }[architecture]
                const sync = await triggerSync(sdkRepo)
                commentURL = (await appendToComment(`The ['sync' run for ${architecture}](${sync.html_url}) was started.`)).html_url
            }

            return `I edited the comment: ${commentURL}`
        }
    } catch (e) {
        await react('confused')
        throw e
    }

    return `Ignoring slash command ${command} in ${commentURL}`
}
