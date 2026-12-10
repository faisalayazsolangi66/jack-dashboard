import { loadStats, bySourceKey, updatedAtOf } from "@/lib/stats";

export const dynamic = "force-dynamic";

function fmt(n) {
  if (n === null || n === undefined) return "—";
  return Number(n).toLocaleString("en-US");
}

function fmtHours(h) {
  if (h === null || h === undefined) return "—";
  return Number(h).toLocaleString("en-US", { maximumFractionDigits: 1 }) + " h";
}

function pct(part, whole) {
  if (!whole) return 0;
  return Math.min(100, Math.round((part / whole) * 100));
}

function shortDate(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Karachi",
    });
  } catch {
    return String(iso);
  }
}

function Progress({ value, max, color }) {
  const p = pct(value, max);
  return (
    <div>
      <div className="flex justify-between text-xs text-slate-400">
        <span>
          {fmt(value)} / {fmt(max)}
        </span>
        <span>{p}%</span>
      </div>
      <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${p}%` }} />
      </div>
    </div>
  );
}

function Section({ title, emoji, updated, children }) {
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold">
          {emoji} {title}
        </h2>
        {updated && <span className="shrink-0 text-xs text-slate-500">Updated {shortDate(updated)}</span>}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, sub }) {
  return (
    <div className="rounded-xl bg-slate-800/70 p-3">
      <div className="text-2xl font-extrabold leading-none">{value}</div>
      <div className="mt-1 text-xs font-medium text-slate-400">{label}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function Badge({ children, tone }) {
  const tones = {
    amber: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    green: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    slate: "bg-slate-500/15 text-slate-300 border-slate-500/30",
    sky: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  };
  return (
    <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${tones[tone] || tones.slate}`}>
      {children}
    </span>
  );
}

function YouTubeCard({ data }) {
  if (!data) return null;
  const m = data.monetization || {};
  return (
    <article className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold leading-tight">{data.label || data.handle}</h3>
          <a href={data.url} target="_blank" rel="noreferrer" className="text-sm text-red-400 underline">
            {data.handle}
          </a>
          <p className="mt-0.5 text-xs text-slate-400">{data.niche}</p>
        </div>
        <Badge tone={data.subscribers >= 1000 ? "green" : "amber"}>{m.status || "—"}</Badge>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Stat label="Subscribers" value={fmt(data.subscribers)} sub={`${fmt(data.views48h)} views in last 48h`} />
        <Stat label="Total views" value={fmt(data.totalViews)} sub={`${data.shortsCount} Shorts · ${data.longVideosCount} long videos`} />
        <Stat label="Watch time" value={fmtHours(data.watchHours)} sub="long videos only count" />
        <Stat
          label="Top Short (28 days)"
          value={data.topShort ? fmt(data.topShort.views) : "—"}
          sub={data.topShort ? data.topShort.title : "—"}
        />
      </div>

      <div className="mt-4 space-y-3">
        <div>
          <div className="mb-1 text-xs font-semibold text-slate-300">Subscribers → 1,000</div>
          <Progress value={data.subscribers} max={data.subscribersGoal || 1000} color="bg-red-500" />
        </div>
        <div>
          <div className="mb-1 text-xs font-semibold text-slate-300">Watch hours → 4,000</div>
          <Progress value={data.qualifiedWatchHours ?? data.watchHours} max={data.watchHoursGoal || 4000} color="bg-emerald-500" />
          <p className="mt-1 text-xs text-slate-500">
            {m.watchProgress || ""} · {m.shortsProgress || ""}
          </p>
        </div>
      </div>

      {data.latestVideos && data.latestVideos.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Latest videos</div>
          <ul className="space-y-2">
            {data.latestVideos.map((v, i) => (
              <li key={i} className="flex items-start justify-between gap-3 text-sm">
                <a href={v.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 text-slate-200 underline decoration-slate-600">
                  <span className="mr-1 text-xs text-slate-500">{v.kind} · {v.date}</span>
                  <span className="block truncate">{v.title}</span>
                </a>
                <span className="shrink-0 rounded-lg bg-slate-800 px-2 py-0.5 text-xs font-bold">{fmt(v.views)} views</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

export default async function Home() {
  const { metrics, stale } = await loadStats();
  const fcai = bySourceKey(metrics, "youtube", "faisal-codes-ai");
  const fv = bySourceKey(metrics, "youtube", "family-verdict");
  const pages = metrics.filter((m) => m.source === "facebook");
  const jobs = bySourceKey(metrics, "jobs", "summary");
  const linkedin = bySourceKey(metrics, "linkedin", "summary");
  const activity = bySourceKey(metrics, "activity", "feed");
  const latestUpdate = metrics
    .map((m) => m.updatedAt)
    .filter(Boolean)
    .sort()
    .pop();

  const totalReels = pages.reduce((s, p) => s + (p.data.reelsPosted || 0), 0);
  const totalFollowers = pages.reduce((s, p) => s + (p.data.followers || 0), 0);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-16 pt-6">
      <header>
        <h1 className="text-3xl font-extrabold leading-tight">Jack&apos;s Dashboard</h1>
        <p className="mt-1 text-sm text-slate-400">
          YouTube · Facebook · Jobs · LinkedIn — everything in one place.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">Last updated {shortDate(latestUpdate)} PKT</span>
          {stale ? (
            <Badge tone="amber">Data may be stale — showing last saved numbers</Badge>
          ) : (
            <Badge tone="green">Live from database</Badge>
          )}
        </div>
      </header>

      <Section title="YouTube" emoji="▶️" updated={updatedAtOf(metrics, "youtube", "faisal-codes-ai")}>
        <div className="space-y-4">
          {fcai && <YouTubeCard data={{ ...fcai, label: "Faisal Codes AI" }} />}
          {fv && <YouTubeCard data={{ ...fv, label: "Family Verdict" }} />}
        </div>
      </Section>

      <Section title="Facebook Pages" emoji="📘" updated={updatedAtOf(metrics, "facebook", "horror-stories")}>
        <div className="mb-3 grid grid-cols-3 gap-2">
          <Stat label="Pages in plan" value={pages.length} />
          <Stat label="Total followers" value={fmt(totalFollowers)} sub="pages with known counts" />
          <Stat label="Reels posted" value={totalReels} sub="Wave 1, Day 1: 6" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {pages.map((p) => {
            const d = p.data;
            return (
              <article key={p.key} className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold leading-tight">{p.label}</h3>
                    <p className="text-xs text-slate-400">
                      {d.niche} · Wave {d.wave} · {d.style}
                    </p>
                  </div>
                  <Badge tone={d.monetization === "On the waitlist" ? "sky" : "slate"}>{d.monetization}</Badge>
                </div>
                <div className="mt-3 flex items-end justify-between">
                  <div>
                    <div className="text-2xl font-extrabold leading-none">{fmt(d.followers)}</div>
                    <div className="mt-1 text-xs text-slate-400">followers</div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-extrabold leading-none">{d.reelsPosted}</div>
                    <div className="mt-1 text-xs text-slate-400">reels posted</div>
                  </div>
                </div>
                {d.latestReel ? (
                  <a href={d.latestReel.url} target="_blank" rel="noreferrer" className="mt-3 block rounded-xl bg-slate-800/70 p-2.5 text-sm text-slate-200 underline decoration-slate-600">
                    <span className="mr-1 text-xs text-slate-500">Latest reel · {d.latestReel.date} · {d.latestReel.durationSec}s</span>
                    <span className="block">{d.latestReel.title}</span>
                  </a>
                ) : (
                  <p className="mt-3 rounded-xl bg-slate-800/70 p-2.5 text-sm text-slate-500">No reel posted yet.</p>
                )}
              </article>
            );
          })}
        </div>
      </Section>

      <Section title="Job Search" emoji="💼" updated={updatedAtOf(metrics, "jobs", "summary")}>
        {jobs && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Applications" value={fmt(jobs.totalApplications)} sub="logged in tracker" />
              <Stat label="InMail credits" value={fmt(jobs.inmailCreditsLeft)} sub="Sales Navigator" />
              <Stat label="Leads" value={fmt(jobs.salesNavigatorLeads)} sub="foreign only" />
            </div>
            <p className="mt-2 text-xs text-slate-500">Target roles: {jobs.targetRoles.join(" · ")}</p>
            <a href={jobs.trackerUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm text-sky-400 underline">
              Open applications tracker →
            </a>

            <div className="mt-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Latest applications</div>
              <ul className="space-y-1.5">
                {jobs.latestApplications.map((a, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 rounded-lg bg-slate-800/70 px-3 py-2 text-sm">
                    <span className="font-medium">
                      {a.company}
                      {a.role && a.role !== "—" ? <span className="text-slate-400"> — {a.role}</span> : ""}
                    </span>
                    <span className="shrink-0 text-xs text-slate-500">{a.date}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Waiting on your decision</div>
              <ul className="space-y-1.5">
                {jobs.openDecisions.map((d, i) => (
                  <li key={i} className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm">
                    <span className="font-medium text-amber-200">{d.title}</span>
                    <span className="block text-xs text-slate-400">{d.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Section>

      <Section title="LinkedIn" emoji="💼" updated={updatedAtOf(metrics, "linkedin", "summary")}>
        {linkedin && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Posts published" value={fmt(linkedin.postsTotal)} sub="since 26 Nov 2026" />
              <Stat label="InMails sent" value={fmt(linkedin.inmails.totalSent)} sub={`${linkedin.inmails.jobSent} job · ${linkedin.inmails.businessSent} business`} />
              <Stat label="Replies" value={linkedin.inmails.replies.length} sub={linkedin.inmails.replies[0]?.result || "—"} />
            </div>
            <div className="mt-4 space-y-2">
              {[
                { label: "Latest personal post", post: linkedin.latestPersonal },
                { label: "Latest company post", post: linkedin.latestCompany },
              ].map(({ label, post }) => (
                <a key={label} href={post.url} target="_blank" rel="noreferrer" className="block rounded-xl bg-slate-800/70 p-3 text-sm text-slate-200 underline decoration-slate-600">
                  <span className="mr-1 text-xs text-slate-500">{label} · {post.date}</span>
                  <span className="block font-medium">{post.title}</span>
                </a>
              ))}
            </div>
            <a href={linkedin.profileUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm text-sky-400 underline">
              Open LinkedIn profile →
            </a>
          </div>
        )}
      </Section>

      <Section title="Latest activity" emoji="🕒" updated={updatedAtOf(metrics, "activity", "feed")}>
        {activity && (
          <ul className="space-y-2">
            {activity.events.map((e, i) => (
              <li key={i} className="flex gap-3 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2.5 text-sm">
                <span className="shrink-0 rounded-md bg-slate-800 px-2 py-0.5 text-xs font-bold text-slate-300">{e.source}</span>
                <span className="min-w-0 flex-1">{e.text}</span>
                <span className="shrink-0 text-xs text-slate-500">
                  {e.date}
                  {e.time ? ` ${e.time}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <footer className="mt-10 border-t border-slate-800 pt-4 text-center text-xs text-slate-500">
        Jack&apos;s Dashboard · Updates hourly from Muse · Numbers come from the real logs, never invented.
      </footer>
    </main>
  );
}
