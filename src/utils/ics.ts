import type {
  AccentKey,
  CalendarAgendaItem,
  CalMetaEntry,
  IcsEvent,
  Workstream,
} from '../types/tracker';
import { resolveIcsProxyEndpoint } from './api';
import { resolveCalStyle, TRACKER_CAL_KEY } from './colors';
import { toDateStr, uid } from './dates';

const DOW_MAP: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

const WIN_TZ_TO_IANA: Record<string, string> = {
  UTC: 'UTC',
  'GMT Standard Time': 'Europe/London',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris',
  'Central European Standard Time': 'Europe/Warsaw',
  'Eastern Standard Time': 'America/New_York',
  'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles',
  'Singapore Standard Time': 'Asia/Singapore',
  'Malay Peninsula Standard Time': 'Asia/Singapore',
  'China Standard Time': 'Asia/Shanghai',
  'Tokyo Standard Time': 'Asia/Tokyo',
  'Korea Standard Time': 'Asia/Seoul',
  'India Standard Time': 'Asia/Kolkata',
  'AUS Eastern Standard Time': 'Australia/Sydney',
  'New Zealand Standard Time': 'Pacific/Auckland',
};

function unescapeIcs(s: string): string {
  return (s || '')
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function convertTzToLocal(
  yr: number,
  mo: number,
  dy: number,
  hh: number,
  mm: number,
  ss: number,
  ianaTz: string
): Date {
  try {
    const utcGuess = new Date(Date.UTC(yr, mo - 1, dy, hh, mm, ss));
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: ianaTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(utcGuess);
    const getPart = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
    const tzAsUtc = Date.UTC(
      getPart('year'),
      getPart('month') - 1,
      getPart('day'),
      getPart('hour') === 24 ? 0 : getPart('hour'),
      getPart('minute'),
      getPart('second')
    );
    const offsetMs = tzAsUtc - utcGuess.getTime();
    return new Date(utcGuess.getTime() - offsetMs);
  } catch {
    return new Date(yr, mo - 1, dy, hh, mm, ss);
  }
}

export function parseIcsDateVal(
  rawVal: string,
  tzid = ''
): { date: string; time: string | null; allDay: boolean } | null {
  const v = (rawVal || '').trim();
  if (/^\d{8}$/.test(v)) {
    return {
      date: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`,
      time: null,
      allDay: true,
    };
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i);
  if (m) {
    const yr = +m[1];
    const mo = +m[2];
    const dy = +m[3];
    const hh = +m[4];
    const mm = +m[5];
    const ss = +(m[6] || 0);
    const isZ = !!m[7];
    const cleanTz = (tzid || '').replace(/^"|"$/g, '').trim();
    const mappedTz = WIN_TZ_TO_IANA[cleanTz] || cleanTz;
    if (isZ || /^(UTC|GMT|Etc\/UTC|Etc\/GMT)$/i.test(mappedTz)) {
      const dt = new Date(Date.UTC(yr, mo - 1, dy, hh, mm, ss));
      return {
        date: toDateStr(dt),
        time: `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`,
        allDay: false,
      };
    }
    if (mappedTz && mappedTz.includes('/')) {
      const dt = convertTzToLocal(yr, mo, dy, hh, mm, ss, mappedTz);
      return {
        date: toDateStr(dt),
        time: `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`,
        allDay: false,
      };
    }
    return {
      date: `${String(yr).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}`,
      time: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
      allDay: false,
    };
  }
  return null;
}

function splitIcsProp(line: string): { propKey: string; tzid: string; val: string } | null {
  let inQ = false;
  let colonIdx = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQ = !inQ;
    else if (ch === ':' && !inQ) {
      colonIdx = i;
      break;
    }
  }
  if (colonIdx < 0) return null;
  const left = line.slice(0, colonIdx);
  const segs = left.split(';');
  const propKey = segs[0].toUpperCase().trim();
  let tzid = '';
  for (let i = 1; i < segs.length; i++) {
    const eq = segs[i].indexOf('=');
    if (eq > 0 && segs[i].slice(0, eq).toUpperCase().trim() === 'TZID') {
      tzid = segs[i].slice(eq + 1).replace(/^"|"$/g, '').trim();
    }
  }
  const val = line.slice(colonIdx + 1);
  return { propKey, tzid, val };
}

function addDurationToTime(timeHHMM: string | null, durStr: string): string | null {
  if (!timeHHMM || !durStr) return null;
  const m = durStr.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/i);
  if (!m) return null;
  const addMins = +(m[1] || 0) * 1440 + +(m[2] || 0) * 60 + +(m[3] || 0);
  if (!addMins) return null;
  const [hh, mm] = timeHHMM.split(':').map(Number);
  const tot = (hh * 60 + mm + addMins) % 1440;
  return `${String(Math.floor(tot / 60)).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`;
}

function parseRRuleString(str: string): Record<string, string> {
  const r: Record<string, string> = {};
  (str || '').split(';').forEach((part) => {
    const [k, v] = part.split('=');
    if (k && v) r[k.toUpperCase().trim()] = v.trim().toUpperCase();
  });
  return r;
}

interface RawVevent {
  summary?: string;
  busyStatus?: string;
  cls?: string;
  dtstart?: string;
  dtstartTz?: string;
  dtend?: string;
  dtendTz?: string;
  duration?: string;
  location?: string;
  description?: string;
  uid?: string;
  status?: string;
  rrule?: string;
  recId?: string;
  recTz?: string;
  exdates: string[];
  rdates: string[];
}

export function parseIcsContent(
  text: string,
  fallbackName: string
): { calName: string; events: IcsEvent[]; validCalendar: boolean } {
  const validCalendar = /BEGIN:VCALENDAR/i.test(text || '');
  const unfolded = (text || '').replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);
  let calName = (fallbackName || 'Calendar').replace(/\.ics$/i, '').trim() || 'Calendar';
  const rawVevents: RawVevent[] = [];
  let inEvent = false;
  let inSubComp = 0;
  let cur: RawVevent | null = null;

  for (const line of lines) {
    const u = line.trim();
    if (u === 'BEGIN:VEVENT') {
      inEvent = true;
      inSubComp = 0;
      cur = { exdates: [], rdates: [] };
      continue;
    }
    if (u === 'END:VEVENT') {
      inEvent = false;
      if (cur && cur.dtstart) rawVevents.push(cur);
      cur = null;
      continue;
    }
    if (inEvent) {
      if (u.startsWith('BEGIN:')) {
        inSubComp++;
        continue;
      }
      if (u.startsWith('END:')) {
        inSubComp = Math.max(0, inSubComp - 1);
        continue;
      }
      if (inSubComp > 0) continue;
    }
    const sp = splitIcsProp(line);
    if (!sp) continue;
    const { propKey, tzid, val } = sp;
    if (!inEvent) {
      if (propKey === 'X-WR-CALNAME' && val.trim()) calName = unescapeIcs(val);
      continue;
    }
    if (!cur) continue;
    if (propKey === 'SUMMARY') cur.summary = val;
    else if (propKey === 'X-MICROSOFT-CDO-BUSYSTATUS') cur.busyStatus = val.trim();
    else if (propKey === 'CLASS') cur.cls = val.trim().toUpperCase();
    else if (propKey === 'DTSTART') {
      cur.dtstart = val;
      cur.dtstartTz = tzid;
    } else if (propKey === 'DTEND') {
      cur.dtend = val;
      cur.dtendTz = tzid;
    } else if (propKey === 'DURATION') cur.duration = val.trim();
    else if (propKey === 'LOCATION') cur.location = val;
    else if (propKey === 'DESCRIPTION') cur.description = val;
    else if (propKey === 'UID') cur.uid = val.trim();
    else if (propKey === 'STATUS') cur.status = val.trim().toUpperCase();
    else if (propKey === 'RRULE') cur.rrule = val.trim();
    else if (propKey === 'RECURRENCE-ID') {
      cur.recId = val.trim();
      cur.recTz = tzid;
    } else if (propKey === 'EXDATE') {
      val.split(',').forEach((tok) => {
        const p = parseIcsDateVal(tok, tzid);
        if (p) cur!.exdates.push(p.date);
      });
    } else if (propKey === 'RDATE') {
      val.split(',').forEach((tok) => {
        const p = parseIcsDateVal(tok, tzid);
        if (p) cur!.rdates.push(p.date);
      });
    }
  }

  const overridesByUid: Record<string, Record<string, RawVevent>> = {};
  rawVevents.forEach((rv) => {
    if (rv.recId && rv.uid) {
      const rp = parseIcsDateVal(rv.recId, rv.recTz || rv.dtstartTz);
      if (rp) {
        if (!overridesByUid[rv.uid]) overridesByUid[rv.uid] = {};
        overridesByUid[rv.uid][rp.date] = rv;
      }
    }
  });

  const busyLabel = (rv: RawVevent) => {
    const s = unescapeIcs(rv.summary || '');
    if (s) return s;
    if (rv.busyStatus) {
      const b = rv.busyStatus.toUpperCase();
      if (b === 'OOF') return 'Out of Office';
      if (b === 'TENTATIVE') return 'Tentative';
      if (b === 'FREE') return 'Free';
      return 'Busy';
    }
    return rv.cls === 'PRIVATE' ? 'Private Appointment' : 'Busy';
  };

  const events: IcsEvent[] = [];
  rawVevents.forEach((rv) => {
    if (rv.status === 'CANCELLED' && !rv.recId) return;
    const st = parseIcsDateVal(rv.dtstart || '', rv.dtstartTz);
    if (!st) return;
    const en = rv.dtend ? parseIcsDateVal(rv.dtend, rv.dtendTz || rv.dtstartTz) : null;
    const computedEndTime =
      en && !st.allDay
        ? en.time
        : !st.allDay && rv.duration
          ? addDurationToTime(st.time, rv.duration)
          : null;
    const titleStr = busyLabel(rv);
    const baseUid = rv.uid || `${titleStr}_${st.date}_${st.time || ''}`;

    if (rv.recId) {
      if (rv.status === 'CANCELLED') return;
      const rp = parseIcsDateVal(rv.recId, rv.recTz || rv.dtstartTz);
      events.push({
        id: uid(),
        uid: `${calName}::${baseUid}::rec_${rp ? rp.date : st.date}`,
        title: titleStr,
        date: st.date,
        endDate: en && st.allDay ? en.date : null,
        time: st.time,
        endTime: computedEndTime,
        allDay: st.allDay,
        location: unescapeIcs(rv.location || ''),
        description: unescapeIcs(rv.description || ''),
        source: calName,
        rrule: null,
        exdates: [],
      });
      return;
    }

    const exSet = new Set(rv.exdates || []);
    const ovMap = (rv.uid ? overridesByUid[rv.uid] : undefined) || {};
    Object.keys(ovMap).forEach((od) => exSet.add(od));

    let spanDays = 0;
    if (en && st.allDay && en.date > st.date) {
      spanDays = Math.round(
        (new Date(`${en.date}T00:00:00`).getTime() - new Date(`${st.date}T00:00:00`).getTime()) /
          86400000
      );
    }

    events.push({
      id: uid(),
      uid: `${calName}::${baseUid}`,
      title: titleStr,
      date: st.date,
      endDate: en && st.allDay ? en.date : null,
      spanDays,
      time: st.time,
      endTime: computedEndTime,
      allDay: st.allDay,
      location: unescapeIcs(rv.location || ''),
      description: unescapeIcs(rv.description || ''),
      source: calName,
      rrule: rv.rrule || null,
      exdates: Array.from(exSet),
      rdates: rv.rdates || [],
    });
  });

  return { calName, events, validCalendar };
}

export function expandRecurringDates(
  ev: IcsEvent,
  rangeStartStr: string,
  rangeEndStr: string
): string[] {
  const rule = parseRRuleString(ev.rrule || '');
  const freq = rule.FREQ;
  if (!freq) return [ev.date];

  const startDt = new Date(`${ev.date}T00:00:00`);
  const winStart = new Date(`${rangeStartStr}T00:00:00`);
  const winEnd = new Date(`${rangeEndStr}T00:00:00`);
  if (winEnd < startDt) return [];

  let untilDt = winEnd;
  if (rule.UNTIL) {
    const up = parseIcsDateVal(rule.UNTIL);
    if (up) {
      const uDt = new Date(`${up.date}T23:59:59`);
      if (uDt < untilDt) untilDt = uDt;
    }
  }
  if (untilDt < startDt) return [];

  const interval = Math.max(1, parseInt(rule.INTERVAL || '1', 10) || 1);
  const maxCount = rule.COUNT ? parseInt(rule.COUNT, 10) : null;
  const exSet = new Set(ev.exdates || []);
  const byMonth = rule.BYMONTH ? rule.BYMONTH.split(',').map(Number) : null;
  const byMonthDay = rule.BYMONTHDAY ? rule.BYMONTHDAY.split(',').map(Number) : null;
  const byDayTokens = rule.BYDAY
    ? (rule.BYDAY.split(',')
        .map((tok) => {
          const m = tok.match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/);
          return m ? { ord: m[1] ? parseInt(m[1], 10) : null, dow: DOW_MAP[m[2]] } : null;
        })
        .filter(Boolean) as { ord: number | null; dow: number }[])
    : null;

  const results: string[] = [];
  let totalGenerated = 0;
  const pushCandidate = (dt: Date) => {
    if (dt < startDt || dt > untilDt) return false;
    totalGenerated++;
    if (maxCount && totalGenerated > maxCount) return true;
    const ds = toDateStr(dt);
    if (dt >= winStart && dt <= winEnd && !exSet.has(ds)) results.push(ds);
    return !!(maxCount && totalGenerated >= maxCount);
  };

  const cur = new Date(startDt);
  if (!maxCount && cur < winStart) {
    const diffDays = Math.floor((winStart.getTime() - cur.getTime()) / 86400000);
    if (freq === 'DAILY' && diffDays > interval * 2) {
      const steps = Math.floor(diffDays / interval) - 1;
      cur.setDate(cur.getDate() + steps * interval);
    } else if (freq === 'WEEKLY' && diffDays > interval * 14) {
      const steps = Math.floor(diffDays / (7 * interval)) - 1;
      cur.setDate(cur.getDate() + steps * 7 * interval);
    }
  }

  let guard = 0;
  if (freq === 'DAILY') {
    while (cur <= untilDt && guard++ < 4000) {
      if (
        (!byMonth || byMonth.includes(cur.getMonth() + 1)) &&
        (!byDayTokens || byDayTokens.some((b) => b.dow === cur.getDay()))
      ) {
        if (pushCandidate(cur)) break;
      }
      cur.setDate(cur.getDate() + interval);
    }
  } else if (freq === 'WEEKLY') {
    const anchor = new Date(cur);
    anchor.setDate(anchor.getDate() - anchor.getDay());
    const targetDows =
      byDayTokens && byDayTokens.length
        ? byDayTokens.map((b) => b.dow).sort((a, b) => a - b)
        : [startDt.getDay()];
    while (anchor <= untilDt && guard++ < 2500) {
      let stop = false;
      for (const dow of targetDows) {
        const cand = new Date(anchor);
        cand.setDate(anchor.getDate() + dow);
        if (cand < startDt) continue;
        if (cand > untilDt) {
          stop = true;
          break;
        }
        if (!byMonth || byMonth.includes(cand.getMonth() + 1)) {
          if (pushCandidate(cand)) {
            stop = true;
            break;
          }
        }
      }
      if (stop) break;
      anchor.setDate(anchor.getDate() + 7 * interval);
    }
  } else if (freq === 'MONTHLY') {
    let y = startDt.getFullYear();
    let m = startDt.getMonth();
    while (guard++ < 1200) {
      const firstOfMo = new Date(y, m, 1);
      if (firstOfMo > untilDt) break;
      const daysInMo = new Date(y, m + 1, 0).getDate();
      const cands: Date[] = [];
      if (byDayTokens && byDayTokens.length) {
        byDayTokens.forEach((bt) => {
          const matching: Date[] = [];
          for (let d = 1; d <= daysInMo; d++) {
            const dt = new Date(y, m, d);
            if (dt.getDay() === bt.dow) matching.push(dt);
          }
          if (bt.ord === null) matching.forEach((x) => cands.push(x));
          else if (bt.ord > 0 && matching[bt.ord - 1]) cands.push(matching[bt.ord - 1]);
          else if (bt.ord < 0 && matching[matching.length + bt.ord]) {
            cands.push(matching[matching.length + bt.ord]);
          }
        });
      } else if (byMonthDay && byMonthDay.length) {
        byMonthDay.forEach((md) => {
          const actual = md > 0 ? md : daysInMo + 1 + md;
          if (actual >= 1 && actual <= daysInMo) cands.push(new Date(y, m, actual));
        });
      } else {
        const dom = startDt.getDate();
        if (dom <= daysInMo) cands.push(new Date(y, m, dom));
      }
      cands.sort((a, b) => a.getTime() - b.getTime());
      let stop = false;
      for (const c of cands) {
        if (pushCandidate(c)) {
          stop = true;
          break;
        }
      }
      if (stop) break;
      m += interval;
      y += Math.floor(m / 12);
      m = m % 12;
    }
  } else if (freq === 'YEARLY') {
    let y = startDt.getFullYear();
    const targetMonths = byMonth && byMonth.length ? byMonth : [startDt.getMonth() + 1];
    while (guard++ < 300) {
      if (new Date(y, 0, 1) > untilDt) break;
      let stop = false;
      for (const mo1 of targetMonths) {
        const m = mo1 - 1;
        const daysInMo = new Date(y, m + 1, 0).getDate();
        const cands: Date[] = [];
        if (byDayTokens && byDayTokens.length) {
          byDayTokens.forEach((bt) => {
            const matching: Date[] = [];
            for (let d = 1; d <= daysInMo; d++) {
              const dt = new Date(y, m, d);
              if (dt.getDay() === bt.dow) matching.push(dt);
            }
            if (bt.ord === null) matching.forEach((x) => cands.push(x));
            else if (bt.ord > 0 && matching[bt.ord - 1]) cands.push(matching[bt.ord - 1]);
            else if (bt.ord < 0 && matching[matching.length + bt.ord]) {
              cands.push(matching[matching.length + bt.ord]);
            }
          });
        } else {
          const dom = byMonthDay?.[0] || startDt.getDate();
          if (dom <= daysInMo) cands.push(new Date(y, m, dom));
        }
        cands.sort((a, b) => a.getTime() - b.getTime());
        for (const c of cands) {
          if (pushCandidate(c)) {
            stop = true;
            break;
          }
        }
        if (stop) break;
      }
      if (stop) break;
      y += interval;
    }
  }

  (ev.rdates || []).forEach((rd) => {
    if (rd >= rangeStartStr && rd <= rangeEndStr && !exSet.has(rd) && !results.includes(rd)) {
      results.push(rd);
    }
  });
  return results;
}

export function buildCalendarMap(params: {
  workstreams: Workstream[];
  icsEvents: IcsEvent[];
  calMeta: Record<string, CalMetaEntry>;
  accent: AccentKey;
  dark: boolean;
  calYear: number;
  calMonth: number;
}): {
  map: Record<string, CalendarAgendaItem[]>;
  lookup: Record<string, CalendarAgendaItem>;
} {
  const { workstreams, icsEvents, calMeta, accent, dark, calYear, calMonth } = params;
  const mStart = new Date(calYear, calMonth, 1);
  mStart.setDate(mStart.getDate() - 7);
  const mEnd = new Date(calYear, calMonth + 1, 0);
  mEnd.setDate(mEnd.getDate() + 14);
  const tStart = new Date();
  tStart.setHours(0, 0, 0, 0);
  const tEnd = new Date(tStart);
  tEnd.setDate(tEnd.getDate() + 14);

  const rangeStartStr = toDateStr(mStart < tStart ? mStart : tStart);
  const rangeEndStr = toDateStr(mEnd > tEnd ? mEnd : tEnd);

  const map: Record<string, CalendarAgendaItem[]> = {};
  const lookup: Record<string, CalendarAgendaItem> = {};
  const distinctSources = Array.from(new Set(icsEvents.map((e) => e.source || 'Imported Calendar')));

  const push = (
    ds: string,
    item: Omit<CalendarAgendaItem, 'dateStr' | 'prepKey'>
  ) => {
    const basePrepKey = `${item.baseKey}@@${ds}`;
    let prepKey = basePrepKey;
    if (lookup[prepKey]) {
      let n = 1;
      while (lookup[n === 1 ? basePrepKey : `${basePrepKey}#${n}`]) {
        const existingKey = n === 1 ? basePrepKey : `${basePrepKey}#${n}`;
        const prev = lookup[existingKey];
        const isDuplicate =
          prev.kind === item.kind &&
          prev.title === item.title &&
          (prev.startTime || '') === (item.startTime || '') &&
          (prev.endTime || '') === (item.endTime || '') &&
          prev.sub === item.sub;
        if (isDuplicate) return;
        n++;
      }
      prepKey = `${basePrepKey}#${n}`;
    }
    const full: CalendarAgendaItem = { ...item, dateStr: ds, prepKey };
    lookup[prepKey] = full;
    if (!map[ds]) map[ds] = [];
    map[ds].push(full);
  };

  if (resolveCalStyle(TRACKER_CAL_KEY, calMeta, distinctSources, accent, dark).enabled) {
    workstreams.forEach((ws) => {
      if (ws.archived) return;
      if (ws.deadline) {
        push(ws.deadline, {
          kind: 'ws',
          baseKey: `ws_${ws.id}`,
          calKey: TRACKER_CAL_KEY,
          calLabel: 'Task',
          wsId: ws.id,
          title: ws.name,
          rawTitle: ws.name,
          sub: 'Workstream Deadline',
          timeSort: '23:50',
        });
      }
      (ws.tasks || []).forEach((t) => {
        if (t.due) {
          push(t.due, {
            kind: 'task',
            baseKey: `task_${t.id}`,
            calKey: TRACKER_CAL_KEY,
            calLabel: 'Task',
            wsId: ws.id,
            taskId: t.id,
            title: t.title,
            rawTitle: t.title,
            sub: `Task Due · ${ws.name}`,
            status: t.status,
            done: t.status === 'done',
            timeSort: '23:55',
          });
        }
        (t.steps || []).forEach((s) => {
          if (s.reminder && s.reminderDate && !s.done) {
            push(s.reminderDate, {
              kind: 'rem',
              baseKey: `rem_${s.id}`,
              calKey: TRACKER_CAL_KEY,
              calLabel: 'Task',
              wsId: ws.id,
              taskId: t.id,
              stepId: s.id,
              title: s.title,
              rawTitle: s.title,
              sub: `Reminder · ${t.title}`,
              timeSort: '23:59',
            });
          }
        });
      });
    });
  }

  icsEvents.forEach((ev) => {
    if (!ev.date) return;
    const src = ev.source || 'Imported Calendar';
    if (!resolveCalStyle(src, calMeta, distinctSources, accent, dark).enabled) return;

    const timeRange = ev.time ? (ev.endTime ? `${ev.time}–${ev.endTime}` : ev.time) : null;
    const mkItem = (): Omit<CalendarAgendaItem, 'dateStr' | 'prepKey'> => ({
      kind: 'ics',
      baseKey: `ics_${ev.uid || ev.id}`,
      calKey: src,
      calLabel: src,
      icsId: ev.id,
      title: ev.rrule ? `↻ ${ev.title}` : ev.title,
      rawTitle: ev.title,
      time: timeRange,
      startTime: ev.time || null,
      endTime: ev.endTime || null,
      allDay: !!ev.allDay,
      isRecurring: !!ev.rrule,
      location: ev.location || '',
      description: ev.description || '',
      sub: `${timeRange ? timeRange + ' · ' : 'All day · '}${ev.location || src}`,
      timeSort: ev.time || '00:00',
    });

    if (ev.rrule) {
      const occDates = expandRecurringDates(ev, rangeStartStr, rangeEndStr);
      occDates.forEach((occDs) => {
        push(occDs, mkItem());
        if (ev.spanDays && ev.spanDays > 1) {
          const sc = new Date(`${occDs}T00:00:00`);
          for (let k = 1; k < Math.min(ev.spanDays, 30); k++) {
            sc.setDate(sc.getDate() + 1);
            push(toDateStr(sc), mkItem());
          }
        }
      });
    } else if (ev.date <= rangeEndStr && (ev.endDate || ev.date) >= rangeStartStr) {
      push(ev.date, mkItem());
      if (ev.endDate && ev.endDate > ev.date) {
        const cur = new Date(`${ev.date}T00:00:00`);
        const end = new Date(`${ev.endDate}T00:00:00`);
        let g = 0;
        while (g++ < 60) {
          cur.setDate(cur.getDate() + 1);
          if (cur >= end) break;
          push(toDateStr(cur), mkItem());
        }
      }
    }
  });

  Object.values(map).forEach((arr) =>
    arr.sort((a, b) => (a.timeSort || '').localeCompare(b.timeSort || ''))
  );

  return { map, lookup };
}

export async function extractIcsFromZipBuffer(
  arrayBuf: ArrayBuffer
): Promise<{ name: string; text: string }[]> {
  const bytes = new Uint8Array(arrayBuf);
  const view = new DataView(arrayBuf);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return [];
  const totalEntries = view.getUint16(eocd + 10, true);
  let cdOffset = view.getUint32(eocd + 16, true);
  const out: { name: string; text: string }[] = [];
  const dec = new TextDecoder('utf-8');

  for (let e = 0; e < totalEntries && cdOffset + 46 <= bytes.length; e++) {
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
    const method = view.getUint16(cdOffset + 10, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const lfhOffset = view.getUint32(cdOffset + 42, true);
    const fileName = dec.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (!/\.ics$/i.test(fileName) || fileName.startsWith('__MACOSX/')) continue;
    if (lfhOffset + 30 > bytes.length || view.getUint32(lfhOffset, true) !== 0x04034b50) continue;
    const lfhNameLen = view.getUint16(lfhOffset + 26, true);
    const lfhExtraLen = view.getUint16(lfhOffset + 28, true);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const compSlice = bytes.subarray(dataStart, dataStart + compSize);

    let text = '';
    if (method === 0) {
      text = dec.decode(compSlice);
    } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(compSlice);
      writer.close();
      const resp = new Response(ds.readable);
      text = await resp.text();
    }
    if (text && /BEGIN:VCALENDAR/i.test(text)) {
      const baseName = fileName.split('/').pop() || fileName;
      out.push({ name: baseName, text });
    }
  }
  return out;
}

export function normalizeSubscribedUrl(rawInput: string): string {
  let u = (rawInput || '').trim().replace(/^['"]+|['"]+$/g, '');
  if (!u) return '';
  u = u.replace(/^webcals?:\/\//i, 'https://');
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  if (/calendar\.google\.com\/calendar\/ical\//i.test(u) && u.includes('#')) {
    u = u.replace(/#/g, '%23');
  }
  try {
    const p = new URL(u);
    if (/outlook\.(office365|office|live)\.com/i.test(p.hostname) && /calendar\.html$/i.test(p.pathname)) {
      p.pathname = p.pathname.replace(/\.html$/i, '.ics');
      return p.toString();
    }
    if (/calendar\.google\.com/i.test(p.hostname)) {
      const src = p.searchParams.get('src');
      if (src && !/\/ical\//i.test(p.pathname)) {
        return `https://calendar.google.com/calendar/ical/${encodeURIComponent(src)}/public/basic.ics`;
      }
      const cid = p.searchParams.get('cid');
      if (cid) {
        try {
          let b64 = cid.replace(/-/g, '+').replace(/_/g, '/');
          while (b64.length % 4) b64 += '=';
          const dec = atob(b64).trim();
          if (dec) {
            return `https://calendar.google.com/calendar/ical/${encodeURIComponent(dec)}/public/basic.ics`;
          }
        } catch {
          // ignore
        }
      }
    }
    if (/dropbox\.com/i.test(p.hostname) && p.searchParams.get('dl') === '0') {
      p.searchParams.set('dl', '1');
      return p.toString();
    }
  } catch {
    // ignore
  }
  return u;
}

function repairCollapsedIcsNewlines(raw: string): string {
  if (!raw || /\r?\n\s*(?:BEGIN:VEVENT|DTSTART|UID:|VERSION:)/i.test(raw)) return raw;
  return raw.replace(
    /\s+(?=(?:BEGIN:(?:VCALENDAR|VEVENT|VTIMEZONE|STANDARD|DAYLIGHT|VALARM|VTODO|VFREEBUSY)|END:(?:VCALENDAR|VEVENT|VTIMEZONE|STANDARD|DAYLIGHT|VALARM|VTODO|VFREEBUSY)|VERSION:|PRODID:|CALSCALE:|METHOD:|TZID[;:]|TZURL[;:]|TZOFFSETFROM:|TZOFFSETTO:|TZNAME:|UID[;:]|DTSTAMP[;:]|DTSTART[;:]|DTEND[;:]|DURATION[;:]|RRULE[;:]|EXDATE[;:]|RDATE[;:]|RECURRENCE-ID[;:]|SUMMARY[;:]|DESCRIPTION[;:]|LOCATION[;:]|STATUS[;:]|CLASS[;:]|PRIORITY:|TRANSP:|SEQUENCE:|CREATED:|LAST-MODIFIED:|ORGANIZER[;:]|ATTENDEE[;:]|CATEGORIES[;:]|URL[;:]|GEO:|ACTION:|TRIGGER[;:]|X-WR-[A-Z0-9-]+:|X-MICROSOFT-[A-Z0-9-]+:|X-APPLE-[A-Z0-9-]+:|X-GOOGLE-[A-Z0-9-]+:))/gi,
    '\r\n'
  );
}

export async function downloadUrlAsIcsFile(normUrl: string, rowName: string): Promise<File> {
  const safeBase =
    (rowName || decodeURIComponent(normUrl.split('/').pop()?.split('?')[0] || 'calendar'))
      .replace(/\.ics$/i, '')
      .trim() || 'calendar';

  const extractIcsTextFromBuffer = async (buf: ArrayBuffer): Promise<string> => {
    const bytes = new Uint8Array(buf);
    if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const entries = await extractIcsFromZipBuffer(buf);
      if (entries.length > 0) {
        return entries[0].text;
      }
    }
    return new TextDecoder('utf-8').decode(bytes);
  };

  const tryParseCalendarText = (raw: string): string | null => {
    const txt = (raw || '').trim();
    const lineMatch = txt.match(/(?:^|\r?\n)(BEGIN:VCALENDAR[\s\S]*END:VCALENDAR)/i);
    if (lineMatch) return repairCollapsedIcsNewlines(lineMatch[1]);
    const match = txt.match(/BEGIN:VCALENDAR[\s\S]*END:VCALENDAR/i);
    if (match) return repairCollapsedIcsNewlines(match[0]);
    if (/BEGIN:VCALENDAR/i.test(txt)) return repairCollapsedIcsNewlines(txt);
    return null;
  };

  const tryFetchAndParse = async (
    fetchUrl: string,
    init: RequestInit,
    timeoutMs: number
  ): Promise<File | null> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(fetchUrl, { ...init, signal: ctrl.signal });
      if (!resp.ok) return null;
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) return null;
      const rawText = await extractIcsTextFromBuffer(await resp.arrayBuffer());
      const parsedIcs = tryParseCalendarText(rawText);
      if (!parsedIcs) return null;
      return new File([parsedIcs], `${safeBase}.ics`, { type: 'text/calendar' });
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  // Primary path: configured server/edge proxy (avoids browser CORS blocks on Outlook, Google, iCloud)
  const proxiedFile = await tryFetchAndParse(
    resolveIcsProxyEndpoint(),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: normUrl }),
    },
    22000
  );
  if (proxiedFile) return proxiedFile;

  // Fallback 1: direct fetch (for local/CORS-enabled feeds)
  const directFile = await tryFetchAndParse(normUrl, {}, 8000);
  if (directFile) return directFile;

  // Fallback 2: CORS-enabled relay proxies for static hosting (e.g. GitHub Pages web & mobile PWA)
  const relayUrls = [
    `https://r.jina.ai/${normUrl}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(normUrl)}`,
    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(normUrl)}`,
  ];
  for (const relayUrl of relayUrls) {
    const relayFile = await tryFetchAndParse(relayUrl, {}, 20000);
    if (relayFile) return relayFile;
  }

  throw new Error('Unable to fetch valid ICS calendar from URL');
}

function escIcs(s: string): string {
  return (s || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function nextDayCompact(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

export function buildExportIcsContent(
  workstreams: Workstream[],
  opts: { incWs: boolean; incTasks: boolean; incRems: boolean; hideDone: boolean }
): { content: string; count: number } {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const vevents: string[] = [];

  const pushAllDay = (uidVal: string, dateStr: string, summary: string, desc: string) => {
    vevents.push(
      [
        'BEGIN:VEVENT',
        `UID:${uidVal}@worktracker.local`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${dateStr.replace(/-/g, '')}`,
        `DTEND;VALUE=DATE:${nextDayCompact(dateStr)}`,
        `SUMMARY:${escIcs(summary)}`,
        desc ? `DESCRIPTION:${escIcs(desc)}` : null,
        'BEGIN:VALARM',
        'TRIGGER:-PT9H',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escIcs(summary)}`,
        'END:VALARM',
        'END:VEVENT',
      ]
        .filter(Boolean)
        .join('\r\n')
    );
  };

  workstreams.forEach((ws) => {
    if (ws.archived) return;
    if (opts.incWs && ws.deadline) {
      pushAllDay(
        `ws-${ws.id}`,
        ws.deadline,
        `[Workstream] ${ws.name}`,
        `Priority: ${ws.priority.toUpperCase()}${ws.remarks ? '\n' + ws.remarks : ''}`
      );
    }
    (ws.tasks || []).forEach((t) => {
      if (opts.hideDone && t.status === 'done') return;
      if (opts.incTasks && t.due) {
        pushAllDay(
          `task-${t.id}`,
          t.due,
          `[Task] ${t.title} (${ws.name})`,
          `Status: ${t.status}${t.notes ? '\n' + t.notes : ''}`
        );
      }
      if (opts.incRems) {
        (t.steps || []).forEach((s) => {
          if (opts.hideDone && s.done) return;
          if (s.reminder && s.reminderDate) {
            pushAllDay(
              `rem-${s.id}`,
              s.reminderDate,
              `[Reminder] ${s.title}`,
              `Task: ${t.title} (${ws.name})`
            );
          }
        });
      }
    });
  });

  if (!vevents.length) return { content: '', count: 0 };
  const content = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Work Tracker//EN',
    'X-WR-CALNAME:Work Tracker',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...vevents,
    'END:VCALENDAR',
  ].join('\r\n');

  return { content, count: vevents.length };
}
