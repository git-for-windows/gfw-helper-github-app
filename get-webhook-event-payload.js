#!/usr/bin/env node

(async () => {
    const fs = require('fs')
    const stringifyBigInt = (_, value) =>
        typeof value === 'bigint' ? JSON.rawJSON(value.toString()) : value

    let eventType = undefined
    let aroundDate = undefined
    let repository = undefined

    // parse arguments, e.g. --event-type=check_run --date='Tue, 21 Nov 2023 11:13:12 GMT'
    const args = process.argv.slice(2)
    while (args.length) {
        let option = args.shift()

        const issueCommentMatch = option.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:pull|issues)\/\d+#issuecomment-(\d+)$/)
        if (issueCommentMatch) {
            eventType = 'issue_comment'
            const githubRequest = require('./GitForWindowsHelper/github-api-request')
            const [owner, repo, comment_id] = issueCommentMatch.slice(1)
            const comment = await githubRequest(console, null, 'GET', `/repos/${owner}/${repo}/issues/comments/${comment_id}`)
            aroundDate = new Date(comment.updated_at)
            continue
        }

        const checkRunCompletedMatch = option.match(
            /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/runs\/(\d+)$/
        )
        if (checkRunCompletedMatch) {
            eventType = 'check_run'
            const githubRequest = require(
                './GitForWindowsHelper/github-api-request'
            )
            const [owner, repo, check_run_id] = checkRunCompletedMatch.slice(1)
            const checkRun = await githubRequest(console, null, 'GET',
                `/repos/${owner}/${repo}/check-runs/${check_run_id}`)
            aroundDate = new Date(checkRun.completed_at)
            continue
        }

        const optionWithArgument = option.match(/^(--[^=]+)=(.*)$/)
        if (optionWithArgument) {
            option = optionWithArgument[1]
            args.unshift(optionWithArgument[2])
        }

        const getArg = () => {
            if (!args.length) throw new Error(`'${option} requires an argument!`)
            return args.shift()
        }

        if (option === '--event-type') eventType = getArg()
        else if (option === '--date') {
            const arg = getArg()
            if (isNaN(Date.parse(arg))) throw new Error(`--date requires a valid date (got '${arg}')`)
            aroundDate = new Date(arg)
        } else if (option === '--repository') repository = getArg()
        else
            throw new Error(`Unhandled option: '${option}`)
    }

    const since = aroundDate ? aroundDate.getTime() - 5 * 60 * 1000 : undefined // 5 minutes before
    const until = aroundDate ? aroundDate.getTime() + 5 * 60 * 1000 : undefined // 5 minutes after

    const localSettings = JSON.parse(fs.readFileSync('local.settings.json'))
    process.env.GITHUB_APP_ID = localSettings.Values.GITHUB_APP_ID
    process.env.GITHUB_APP_PRIVATE_KEY = localSettings.Values.GITHUB_APP_PRIVATE_KEY

    const repositoryID = !repository ? false : await (async () => {
        const [owner, repo] = repository.split('/')
        const getInstallationIdForRepo = require('./GitForWindowsHelper/get-installation-id-for-repo')
        const installationId = await getInstallationIdForRepo(console, owner, repo)
        const getInstallationAccessToken = require('./GitForWindowsHelper/get-installation-access-token')
        const token = await getInstallationAccessToken(console, installationId)
        const gitHubRequest = require('./GitForWindowsHelper/github-api-request')
        return (await gitHubRequest(console, token, 'GET', `/repos/${repository}`)).id
    })()

    const gitHubRequestAsApp = require('./GitForWindowsHelper/github-api-request-as-app')

    const getAtCursor = async cursor => {
        const answer = await gitHubRequestAsApp(console, 'GET', `/app/hook/deliveries?per_page=30${cursor ? `&cursor=${cursor}` : ''}`)
        answer.forEach(e => {
            e.id = BigInt(e.id)
            e.epoch = (new Date(e.delivered_at)).getTime()
        })
        // sort newest to oldest
        answer.sort((a, b) => b.epoch - a.epoch)
        const events = answer.filter(e => {
            if (eventType && e.event !== eventType) return false
            if (since && e.epoch < since) return false
            if (until && e.epoch > until) return false
            if (repositoryID && e.repository_id !== repositoryID) return false
            return true
        })
        const newest = answer.shift()
        const oldest = answer.pop() || newest
        return {
            events, newest, oldest
        }
    }

    const getMatchingEvents = async () => {
        let answer = await getAtCursor()

        if (!since || !until || answer.newest === answer.oldest) return answer.events

        if (answer.oldest.epoch < since) return answer.events

        if (answer.oldest.epoch > until) {
            let tooNew = answer.oldest
            // first find a good starting cursor
            while (answer.oldest?.epoch && answer.oldest.epoch > until) {
                tooNew = answer.oldest

                const previousAnswer = answer
                const idSpan = answer.newest.id - answer.oldest.id
                let timeSpan = BigInt(answer.newest.epoch - answer.oldest.epoch)
                let cursor = (answer.oldest.id * timeSpan -
                    idSpan * BigInt(answer.oldest.epoch - until)) / timeSpan
                for (;;) {
                    answer = await getAtCursor(cursor)
                    console.error('got answer ' +
                        JSON.stringify(answer, stringifyBigInt) +
                        ` for cursor ${cursor}`)
                    if (answer.newest) break
                    timeSpan *= 2n
                    const newCursor = (previousAnswer.oldest.id * timeSpan -
                        idSpan * BigInt(previousAnswer.oldest.epoch - until)) /
                        timeSpan
                    if (newCursor === cursor) break
                    cursor = newCursor
                }
                console.error('got final answer ' +
                    JSON.stringify(answer, stringifyBigInt) +
                    ` for cursor ${cursor}`)
            }

            while (answer.newest?.epoch && answer.newest.epoch < until) {
                const tooOldID = answer.newest.id
                // we overshot, now the time window does not include `until`, backtrack via bisecting
                const idSpan = tooNew.id - answer.newest.id
                const timeSpan = BigInt(tooNew.epoch - answer.newest.epoch)
                let cursor = (tooNew.id * timeSpan -
                    idSpan * BigInt(tooNew.epoch - until)) / timeSpan
                answer = await getAtCursor(cursor)
                // if we received events from the same time window, shift back by the same amount
                while (tooOldID === answer.newest.id) {
                    cursor += (cursor - tooOldID)
                    answer = await getAtCursor(cursor)
                }
            }

            while (answer.oldest?.epoch && answer.oldest.epoch > until) {
                // we overshot, maybe again, now even the oldest is too new
                answer = await getAtCursor(answer.oldest.id - 1n)
            }
        }

        const events = [...answer.events]
        while (answer.oldest?.epoch && answer.oldest.epoch > since) {
            answer = await getAtCursor(answer.oldest.id - 1n)
            events.push(...answer.events)
        }

        return events
    }

    const events = await getMatchingEvents()
    for (const e of events) {
        const fullEvent = await gitHubRequestAsApp(console, 'GET', `/app/hook/deliveries/${e.id}`)
        console.log(`id: ${e.id}\naction: ${e.action}\nevent: ` +
            JSON.stringify(fullEvent, stringifyBigInt, 2))
    }
})().catch(e => {
    console.error(e)
    process.exitCode = 1
})
