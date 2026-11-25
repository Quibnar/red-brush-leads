import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { DB, FILES, firestore, bucket, FieldValue, reset } from '../test/fake-admin';

const SECRETS: Record<string, string> = { ANTHROPIC_API_KEY: 'sk-test', GEMINI_API_KEY: 'g-test', PINTEREST_APP_SECRET: 'not-configured' };
vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => firestore, FieldValue }));
vi.mock('firebase-admin/storage', () => ({ getStorage: () => ({ bucket: () => bucket }) }));
vi.mock('firebase-functions/params', () => ({ defineSecret: (name: string) => ({ name, value: () => SECRETS[name] ?? '' }) }));

// ── Fake network ─────────────────────────────────────────────────────────────
type Req = { url: string; body: Record<string, unknown> };
const reqs: Req[] = [];
let webSearchEnabled = false;
const PNG = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
const goodPitch = {
  idea: 'Sage cabinets for fall', angle: 'Sage green shaker cabinets with brass pulls in a sunny kitchen.',
  whyNow: [{ signal: 'Cabinet leads doubled this month', source: 'internal', url: '' }],
  template: 'palette', kicker: 'Kitchen refresh', headline: 'Sage Green Cabinets',
  palette: [{ brand: 'Sherwin-Williams', name: 'Clary Sage', code: 'SW 6178', hex: '#ACAD97' },
    { brand: 'Sherwin-Williams', name: 'Alabaster', code: 'SW 7008', hex: '#EDEAE0' }],
  scene: 'Sunny kitchen with sage shaker cabinets, white oak floors, brass pulls, alabaster walls.',
  pinTitle: 'Sage Green Kitchen Cabinet Ideas', pinDescription: 'Sage green cabinets bring calm to a kitchen. See more ideas.',
  altText: 'Kitchen with sage green cabinets', link: 'https://redbrushpainting.com/services/cabinet-painting-refinishing', keywords: ['sage cabinets'],
};

function respond(status: number, body: unknown) {
  const text = JSON.stringify(body);
  return { ok: status < 400, status, text: async () => text, json: async () => JSON.parse(text) };
}
(globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: { body?: string }) => {
  let body: Record<string, unknown> = {};
  try { body = init?.body ? JSON.parse(init.body) : {}; } catch { body = { raw: init?.body }; }
  reqs.push({ url, body });
  if (url.includes('api.anthropic.com')) {
    if (body.tools && !webSearchEnabled) return respond(400, { error: { message: 'web_search tool is not enabled for this organization' } });
    const sys = String(body.system || '');
    const msgs = body.messages as Array<{ content: unknown }>;
    const last = JSON.stringify(msgs[msgs.length - 1].content);
    let text = '';
    if (sys.includes('creative strategist')) text = JSON.stringify({ pitches: [goodPitch, { idea: 'broken' }] });
    else if (last.includes('"type":"image"')) text = JSON.stringify({ reviews: [{ index: 0, score: 9, wallMatch: 'good', issues: [] }, { index: 1, score: 5, wallMatch: 'off', issues: ['warped stool'] }] });
    else text = 'Good call — warmer brass.\n```json\n' + JSON.stringify({ headline: 'Sage & Brass Kitchen' }) + '\n```';
    return respond(200, { content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } });
  }
  if (url.includes('generativelanguage.googleapis.com')) {
    return respond(200, { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG } }] } }] });
  }
  if (url.startsWith('https://api.pinterest.com/v5/pins')) return respond(201, { id: '4242' });
  if (url.startsWith('https://api.pinterest.com/v5/user_account')) return respond(200, { username: 'redbrush' });
  return respond(404, { message: 'unexpected ' + url });
};

type Callable = { run: (req: unknown) => Promise<unknown> };
type Sched = { run: (ev?: unknown) => Promise<void> };
let pg: { postGenerator: Callable; postGeneratorScout: Sched; postGeneratorPublisher: Sched };
const admin = { auth: { uid: 'u1', token: { admin: true, email: 'op@test' } } };
const call = (data: Record<string, unknown>, who: unknown = admin) => pg.postGenerator.run({ data, ...(who as object), rawRequest: {} });

beforeAll(async () => {
  pg = (await import('./post-generator')) as unknown as typeof pg;
});

function seed() {
  const now = Date.now();
  const iso = (d: number) => new Date(now - d * 86400000).toISOString();
  DB.leads = {
    a: { createdAtISO: iso(1), projectType: 'cabinets', description: 'Jane Doe wants sage cabinets, call 916-555-0100', email: 'jane@example.com', firstName: 'Jane', source: { citySlug: 'roseville', serviceSlug: 'cabinet-painting-refinishing' } },
    b: { createdAtISO: iso(3), projectType: 'cabinets', description: 'navy island', source: { citySlug: 'folsom' } },
  };
  DB.sessions = { s1: { firstSeenAtISO: iso(1), landingPage: '/services/cabinet-painting-refinishing', isBot: false, status: 'converted', utm: {} } };
  DB.services = { 'cabinet-painting-refinishing': { name: 'Cabinet Painting', active: true } };
  DB.cities = { roseville: { name: 'Roseville' }, folsom: { name: 'Folsom' } };
  DB.settings = { postGenerator: { guidance: 'Favor warm colors', pitchesPerNight: 2, maxPendingPitches: 1 } };
}

beforeEach(() => { reset(); reqs.length = 0; seed(); SECRETS.PINTEREST_APP_SECRET = 'not-configured'; delete process.env.PINTEREST_APP_ID; });

describe('post generator end to end', () => {
  it('refuses non-admins', async () => {
    await expect(call({ action: 'scout' }, { auth: { uid: 'x', token: {} } })).rejects.toThrow(/Admin access/);
    await expect(call({ action: 'scout' }, {})).rejects.toThrow(/Sign in/);
  });

  it('scouts with aggregate data only, falls back when web search is off, drops invalid pitches', async () => {
    const r = await call({ action: 'scout', count: 3 }) as { created: string[]; errors: string[] };
    expect(r.created).toHaveLength(1);
    expect(r.errors[0]).toMatch(/pitch 1/);
    const claudeCalls = reqs.filter((q) => q.url.includes('anthropic'));
    expect(claudeCalls[0].body.tools).toBeTruthy();           // tried web search
    expect(claudeCalls[1].body.tools).toBeUndefined();        // fell back without it
    const prompt = JSON.stringify(claudeCalls[1].body.messages);
    expect(prompt).toContain('cabinets 2');                  // aggregate counts present
    expect(prompt).toContain('sage 1');
    expect(prompt).toContain('Favor warm colors');           // operator guidance
    expect(prompt).not.toMatch(/Jane|jane@example|555-0100/); // no PII
    const post = DB.generatedPosts[r.created[0]] as { stage: string; pitch: { link: string } };
    expect(post.stage).toBe('pitch');
    expect(DB.postGeneratorRuns).toBeTruthy();
  });

  it('runs a post from pitch to posted on Pinterest', async () => {
    const { created } = await call({ action: 'scout', count: 1 }) as { created: string[] };
    const postId = created[0];

    await expect(call({ action: 'schedule', postId, destination: 'manual', atISO: new Date(Date.now() + 3600e3).toISOString() }))
      .rejects.toThrow(/Can't schedule/);
    await call({ action: 'approvePitch', postId });

    const chat = await call({ action: 'chat', postId, message: 'warmer please' }) as { reply: string; pitch: { headline: string } };
    expect(chat.pitch.headline).toBe('Sage & Brass Kitchen');
    expect(chat.reply).not.toContain('```');

    const gen = await call({ action: 'generate', postId, count: 2 }) as { images: Array<{ path: string; review?: { score: number } }> };
    expect(gen.images).toHaveLength(2);
    expect(FILES[gen.images[0].path]).toBeTruthy();
    expect(gen.images[1].review?.score).toBe(5);
    const gemini = reqs.find((q) => q.url.includes('generativelanguage'))!;
    expect(gemini.url).toContain('gemini-2.5-flash-image:generateContent');
    expect(JSON.stringify(gemini.body)).toContain('"aspectRatio":"2:3"');
    expect(JSON.stringify(gemini.body)).toContain('NO text');

    const img = await call({ action: 'imageData', path: gen.images[0].path }) as { b64: string };
    expect(img.b64).toBe(PNG);
    await expect(call({ action: 'imageData', path: '../secrets' })).rejects.toThrow(/Bad path/);

    const finalPath = `postGenerator/final/${postId}-1.png`;
    await expect(call({ action: 'approveCreative', postId, finalPath })).rejects.toThrow(/Upload the final image/);
    FILES[finalPath] = { buf: Buffer.from('png'), contentType: 'image/png' };
    await call({ action: 'approveCreative', postId, finalPath, finalUrl: 'https://x/final.png', design: { template: 'palette' } });

    await expect(call({ action: 'schedule', postId, destination: 'pinterest', atISO: new Date(Date.now() + 3600e3).toISOString() }))
      .rejects.toThrow(/board/);
    await expect(call({ action: 'schedule', postId, destination: 'pinterest', boardId: 'b1', atISO: '2020-01-01T00:00:00Z' }))
      .rejects.toThrow(/past/);
    await call({ action: 'schedule', postId, destination: 'pinterest', boardId: 'b1', boardName: 'Paint Ideas', atISO: new Date(Date.now() + 60e3).toISOString() });

    // Not yet due → publisher leaves it alone
    await pg.postGeneratorPublisher.run();
    expect((DB.generatedPosts[postId] as { stage: string }).stage).toBe('scheduled');

    // Due but Pinterest not connected → stays scheduled, flagged
    (DB.generatedPosts[postId] as { schedule: { atISO: string } }).schedule.atISO = new Date(Date.now() - 60e3).toISOString();
    await pg.postGeneratorPublisher.run();
    const blocked = DB.generatedPosts[postId] as { stage: string; schedule: { blocked?: string } };
    expect(blocked.stage).toBe('scheduled');
    expect(blocked.schedule.blocked).toMatch(/not connected/);

    // Connect Pinterest → publisher posts it with attribution UTMs
    process.env.PINTEREST_APP_ID = 'app';
    SECRETS.PINTEREST_APP_SECRET = 'secret';
    DB.integrations = { pinterest: { accessToken: 'AT', expiresAtISO: new Date(Date.now() + 3600e3).toISOString() } };
    await pg.postGeneratorPublisher.run();
    const posted = DB.generatedPosts[postId] as { stage: string; publish: { pinId: string; url: string }; schedule: { blocked?: string } };
    expect(posted.stage).toBe('posted');
    expect(posted.publish.pinId).toBe('4242');
    expect(posted.schedule.blocked).toBeUndefined();
    const pinReq = reqs.find((q) => q.url.endsWith('/v5/pins'))!;
    expect(pinReq.body.board_id).toBe('b1');
    expect(String(pinReq.body.link)).toContain(`utm_content=${postId}`);
    expect(pinReq.body.title).toBe('Sage Green Kitchen Cabinet Ideas');

    // Posted posts can't be posted again
    await expect(call({ action: 'postNow', postId })).rejects.toThrow(/Can't postNow/);
  });

  it('rejects with a reason and the nightly scout respects the pending cap', async () => {
    const { created } = await call({ action: 'scout', count: 1 }) as { created: string[] };
    // one pitch pending, cap is 1 → nightly skips
    const before = reqs.length;
    await pg.postGeneratorScout.run();
    expect(reqs.length).toBe(before);
    await call({ action: 'rejectPitch', postId: created[0], reason: 'too cold' });
    expect((DB.generatedPosts[created[0]] as { rejectReason: string }).rejectReason).toBe('too cold');
    // now there's room → nightly runs and the rejection is in the prompt
    webSearchEnabled = true;
    await pg.postGeneratorScout.run();
    const last = reqs.filter((q) => q.url.includes('anthropic')).pop()!;
    expect(JSON.stringify(last.body.messages)).toContain('rejected because: too cold');
    webSearchEnabled = false;
  });

  it('manual destination: schedule then mark posted by hand', async () => {
    const { created } = await call({ action: 'scout', count: 1 }) as { created: string[] };
    const postId = created[0];
    await call({ action: 'approvePitch', postId });
    FILES[`postGenerator/final/${postId}-1.png`] = { buf: Buffer.from('png'), contentType: 'image/png' };
    await call({ action: 'approveCreative', postId, finalPath: `postGenerator/final/${postId}-1.png` });
    await call({ action: 'schedule', postId, destination: 'manual', atISO: new Date(Date.now() - 60e3).toISOString() });
    await pg.postGeneratorPublisher.run(); // manual posts are never auto-posted
    expect((DB.generatedPosts[postId] as { stage: string }).stage).toBe('scheduled');
    await call({ action: 'markPosted', postId, url: 'https://pinterest.com/pin/1' });
    expect((DB.generatedPosts[postId] as { stage: string }).stage).toBe('posted');
  });
});
