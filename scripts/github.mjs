// The few GitHub calls the review needs, with the workflow's own token.
const repo = process.env.GITHUB_REPOSITORY

export async function github(path, { method = 'GET', body, accept = 'application/vnd.github+json', raw = false } = {}) {
  const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
    method,
    headers: { authorization: `Bearer ${process.env.GH_TOKEN}`, accept, 'x-github-api-version': '2022-11-28' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(60_000)
  })
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${(await response.text()).slice(0, 300)}`)
  if (response.status === 204) return null
  return raw ? Buffer.from(await response.arrayBuffer()) : response.json()
}

export async function pages(path) {
  const all = []
  for (let page = 1; page <= 30; page++) {
    const list = await github(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`)
    all.push(...list)
    if (list.length < 100) return all
  }
  throw new Error(`${path}: too many`)
}

export const setStatus = (sha, { state, description }) =>
  github(`statuses/${sha}`, { method: 'POST', body: { state, context: 'AI review note', description: description.slice(0, 140) } })
