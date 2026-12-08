#!/usr/bin/env python3
"""
2026년 장애인 재난안전 실태조사 (SNUM=666, survey.metrix.co.kr)
반자동 템퍼몽키 유저스크립트(.user.js) + 반자동 대시보드(.html) 통합 생성기

입력:
  - data/quotas/quota_metrix_disability_disaster_2026_all_44.json (강영미 22부 + 김정례 22부 = 44부, 60링크)
출력:
  - scripts/semi_auto/2026_장애인재난안전_반자동_템퍼몽키.user.js
  - scripts/semi_auto/2026_장애인재난안전_강영미_김정례_44명_반자동_대시보드.html
"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
QUOTA_ALL_PATH = ROOT / "data" / "quotas" / "quota_metrix_disability_disaster_2026_all_44.json"
OUT_DIR = ROOT / "scripts" / "semi_auto"
OUT_USERJS = OUT_DIR / "2026_장애인재난안전_반자동_템퍼몽키.user.js"
OUT_DASH = OUT_DIR / "2026_장애인재난안전_강영미_김정례_44명_반자동_대시보드.html"
OUT_RECORDS_JSON = ROOT / "src" / "config" / "disability-semi-auto-records.json"

BASE_URL = "https://survey.metrix.co.kr/?ACCESS_KEY=9bd8c5d7fb6341259b9f&grpid=&UID="
GOOGLE_SHEET_URL = "https://docs.google.com/spreadsheets/d/1Yn6o4EDXNiPTGvBDJ9nh5X6t7Qm3U9F36vza-sgaRPI/edit"


def parse_code(val, default=1):
    s = str(val or "").strip()
    m = re.match(r"^(\d+)\s*:", s)
    return int(m.group(1)) if m else default


def parse_codes(val):
    s = str(val or "").strip()
    if not s or "해당없음" in s:
        return []
    return [int(x) for x in re.findall(r"(?:^|[,\s/])(\d+)\s*:", s)]


def parse_proxy(rec):
    q15 = parse_code(rec.get("qq15"), 2)
    if q15 != 1:
        return {"qq15": 2}
    d = str(rec.get("proxy_detail") or "")
    def get_k(name, fb):
        m = re.search(rf"{name}\s*=\s*(\d+)", d)
        return int(m.group(1)) if m else fb
    return {
        "qq15": 1,
        "qq16": get_k("QQ16", 1),
        "qq17": get_k("QQ17", 1),
        "qq19": get_k("QQ19", 1),
        "qq20": get_k("QQ20", 1),
        "qq18": get_k("QQ18", 2),
    }


def parse_sq_members(rec):
    sq_code = parse_code(rec.get("sq"), 1)
    if sq_code == 1:
        return {"sq": 1, "cnt": 0, "members": []}
    s = str(rec.get("sqq_summary") or "")
    rel_map = [
        ("배우자", 2, "배우자"),
        ("부모", 1, "부모"),
        ("형제자매", 3, "형제자매"),
        ("자녀", 4, "자녀"),
    ]
    # Split by "), "
    parts = [p.strip() for p in re.split(r"\)\s*,\s*", s) if p.strip()]
    members = []
    for p in parts:
        rel_k, rel_v = 2, "배우자"
        for kw, k, v in rel_map:
            if p.startswith(kw):
                rel_k, rel_v = k, v
                break
        sex_k, sex_v = (1, "남자") if re.search(r"[(,\s]남[,)\s]", p) else (2, "여자")
        ym = re.search(r"(19\d\d|20\d\d)", p)
        by = int(ym.group(1)) if ym else 1975
        has_dis = 1 if "등록장애" in p else 2
        dis_k, dis_v = (4, "청각장애") if "청각" in p else (1, "지체장애")
        deg_k, deg_v = (1, "장애의 정도가 심한 장애인(구 1~3급)") if "중증" in p else (2, "장애의 정도가 심하지 않은 장애인(구 4~6급)")
        members.append({
            "rel_k": rel_k, "rel_v": rel_v,
            "sex_k": sex_k, "sex_v": sex_v,
            "by": by,
            "cohab_k": 1, "cohab_v": "동거",
            "dis_yn_k": has_dis, "dis_yn_v": "있음" if has_dis == 1 else "없음",
            "dis_k": dis_k, "dis_v": dis_v,
            "deg_k": deg_k, "deg_v": deg_v,
        })
    return {"sq": 2, "cnt": len(members) or 1, "members": members}


def parse_a6_1(s):
    # "의사파악4/표현4/위험인지4/돌발1(없음)/공간인지4/주소인지1(예)"
    nums = [int(x) for x in re.findall(r"(?:의사파악|표현|위험인지|돌발|공간인지|주소인지)(\d+)", str(s or ""))]
    if len(nums) == 6:
        return nums
    return [4, 4, 4, 1, 4, 1]


def parse_e9_contacts(rec):
    # "1순위:배우자(10분), 2순위:돌봄지원인(25분)"
    rel_kw = [
        ("배우자", 1), ("부모", 2), ("자녀", 3), ("형제", 4), ("조부모", 5),
        ("손자녀", 6), ("친척", 7), ("이웃", 8), ("돌봄", 9), ("근로지원인", 10),
        ("사회복지", 11),
    ]
    s = str(rec.get("e9_contacts") or "")
    out = []
    for part in s.split(","):
        part = part.strip()
        if not part:
            continue
        k = 8
        for kw, code in rel_kw:
            if kw in part:
                k = code
                break
        mm = re.search(r"(\d+)\s*분", part)
        mins = int(mm.group(1)) if mm else 20
        out.append([k, mins])
    cnt = int(rec.get("e9_1") or len(out) or 1)
    while len(out) < min(cnt, 3):
        out.append([8, 20])
    return out[:3]


def parse_g1(s):
    # "1순위:②맞춤 대피·구조 계획 / 2순위:④대피소 편의시설 확충"
    circle = "①②③④⑤⑥⑦⑧⑨⑩⑪"
    found = []
    for ch in str(s or ""):
        if ch in circle:
            found.append(circle.index(ch) + 1)
    if len(found) >= 2 and found[0] != found[1]:
        return [found[0], found[1]]
    return [2, 4]


def build_compact_records(data):
    records = []
    for r in data["items"]:
        proxy = parse_proxy(r)
        sq_info = parse_sq_members(r)
        a61 = parse_a6_1(r.get("a6_1_profile"))
        e9c = parse_e9_contacts(r)
        g1 = parse_g1(r.get("g1"))
        c4_code = parse_code(r.get("c4"), 2)
        c4_sub_m = re.search(r"=\s*(\d+)", str(r.get("c4_sub") or ""))
        c4_sub_val = int(c4_sub_m.group(1)) if c4_sub_m else 3

        # D1 experience profile: 0=none, 1=some
        d1_none = "전혀 없음" in str(r.get("d1") or "")
        # F1 experience
        f1_code = parse_code(r.get("f1"), 1)
        f2_1_1 = parse_code(r.get("f2_1_1"), 1) if f1_code >= 2 else 0
        f2_1_2 = parse_codes(r.get("f2_1_2")) if f1_code >= 2 else []
        f2_1_4 = parse_codes(r.get("f2_1_4")) if f1_code >= 2 else []

        rec = {
            "id": f"{'강' if r['interviewer_no'] == 4 else '김'}{r['seq']:02d}",
            "seq": r["seq"],
            "ino": r["interviewer_no"],
            "iname": r["interviewer_name"],
            "iphone": r["interviewer_phone"],
            "uid": str(r["uid"]),
            "url": r["survey_url"],
            "ddq": r["ddq_code"],
            "src": r["source_type"],
            "org_no": r.get("org_no", ""),
            "org_name": r.get("org_name", ""),
            "ddq_org": r.get("ddq_org_input", ""),
            "org_info": r.get("org_info", "-"),
            "a1_r": r["a1_r_code"],
            "a1_rl": r["a1_r_label"],
            "a1": r["a1_code"],
            "a1_l": r["a1_label"],
            "a3": r["a3_code"],
            "a3_l": r["a3_label"],
            "name": r["name"],
            "phone": r["dq2_phone"],
            "sex": r["gender"],
            "qq5": parse_code(r["qq5"], 1),
            "by": r["birth_year"],
            "bm": r["birth_month"],
            "age": r["age"],
            "sido": r["sido"],
            "sgg": r["sigungu"],
            "emd": r["emd"],
            "qq1k": str(r["qq1_key"]),
            "qq2": parse_code(r["qq2"], 4),
            "qq3": parse_code(r["qq3"], 3),
            "qq6": parse_code(r["qq6"], 2),
            "qq7": parse_code(r["qq7"], 3),
            "qq8": parse_code(r["qq8"], 1),
            "qq9": parse_code(r["qq9"], 2) if parse_code(r["qq8"], 1) == 1 else 0,
            "qq10": parse_code(r["qq10"], 1),
            "qq11": parse_code(r["qq11"], 3),
            "qq12": parse_code(r["qq12"], 1),
            "qq13": int(r["qq13"]) if str(r.get("qq13", "")).isdigit() else 0,
            "qq14": int(r["qq14"]),
            "qq21": parse_code(r["qq21"], 9),
            "qq22": parse_code(r["qq22"], 4),
            "qq23": parse_code(r["qq23"], 1),
            "proxy": proxy,
            "sq": sq_info,
            "a2": parse_code(r["a2"], 2),
            "a2_1": parse_code(r["a2_1"], 5) if parse_code(r["a2"], 2) == 2 else 0,
            "a2_2": parse_code(r["a2_2"], 1) if parse_code(r["a2"], 2) == 2 else 0,
            "a2_3": parse_code(r["a2_3"], 3) if parse_code(r["a2_2"], 1) == 2 else 0,
            "a4": parse_code(r["a4"], 2),
            "a4_1": parse_codes(r["a4_1"]),
            "a5": parse_code(r["a5"], 2),
            "a5_1": parse_codes(r["a5_1"]),
            "a6": parse_code(r["a6"], 1),
            "a6_1": a61,
            "a7": parse_code(r["a7"], 3),
            "a8": parse_codes(r["a8"]) or [27],
            "a8_1": parse_codes(r["a8_1"]) or [5],
            "a8_2": parse_code(r["a8_2"], 2) if 5 not in (parse_codes(r["a8_1"]) or [5]) else 0,
            "a9": parse_code(r["a9"], 4),
            "a10": parse_codes(r["a10"]) or [13],
            "a11": parse_code(r["a11"], 4),
            "a11_1": parse_codes(r["a11_1"]) if parse_code(r["a11"], 4) != 4 else [],
            "b2": parse_code(r["b2"], 1),
            "c2": parse_code(r["c2"], 1),
            "c4": c4_code,
            "c4_sub": c4_sub_val,
            "c5": parse_code(r["c5"], 1),
            "c6": parse_code(r["c6"], 2),
            "c6_1": parse_codes(r["c6_1"]) if parse_code(r["c6"], 2) == 1 else [],
            "d1_none": d1_none,
            "d2_has_exp": ("경험 없음" not in str(r.get("d2_exp") or "")),
            "d2_1": parse_codes(r["d2_1"]) or [2],
            "e2": parse_code(r["e2"], 1),
            "e7_1": parse_code(r["e7_1"], 2),
            "e7_1_1": parse_code(r["e7_1_1"], 1) if parse_code(r["e7_1"], 2) == 2 else 0,
            "e8": parse_code(r["e8"], 1),
            "e9": parse_code(r["e9"], 1),
            "e9_1": int(r.get("e9_1") or 2),
            "e9c": e9c,
            "f1": f1_code,
            "f2_1_1": f2_1_1,
            "f2_1_2": f2_1_2 or ([2] if f1_code >= 2 else []),
            "f2_1_4": f2_1_4 or ([1] if f1_code >= 2 else []),
            "f3": parse_code(r["f3"], 2),
            "g1": g1,
            "g2": parse_code(r["g2"], 2),
            "g3": parse_code(r["g3"], 1),
            "g4": parse_code(r["g4"], 2),
            "g5": parse_code(r["g5"], 1),
            "g6": parse_code(r["g6"], 1),
            "g18": parse_code(r["g18"], 2),
            "g19": r["g19"],
            # 표시용 요약 문자열
            "summary_b1": r["b1_summary"],
            "summary_d1": r["d1"],
            "summary_e9": r["e9_contacts"],
            "summary_sqq": r["sqq_summary"],
        }
        records.append(rec)
    return records


USERSCRIPT_TEMPLATE = r"""// ==UserScript==
// @name         2026 장애인 재난안전 실태조사 반자동 도우미 (강영미·김정례 44부)
// @namespace    https://survey.metrix.co.kr/disability2026
// @version      1.5.1
// @description  메트릭스 SNUM=666 장애인 재난안전 실태조사 반자동 도우미 (2분~2분30초 자동 속도조절, DDQ 완료 직전 안전정지, 완료 시 대시보드 자동 완료 반영)
// @author       AutoSurvey
// @match        https://survey.metrix.co.kr/*
// @match        http://survey.metrix.co.kr/*
// @match        https://*/disability-semi-auto.html*
// @match        http://*/disability-semi-auto.html*
// @match        file:///*%EB%8C%80%EC%8B%9C%EB%B3%B4%EB%93%9C*.html*
// @match        file:///*대시보드*.html*
// @match        file:///*disability*.html*
// @run-at       document-end
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @grant        unsafeWindow
// ==/UserScript==

(function () {
  'use strict';

  var pageWin = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;

  var GM_DONE_KEY = 'DIS2026_DONE_SYNC_V1';
  function gmGetDoneMap() {
    try {
      if (typeof GM_getValue === 'function') {
        var v = GM_getValue(GM_DONE_KEY, {});
        if (v && typeof v === 'object') return v;
      }
    } catch (_) {}
    return {};
  }
  function gmSetDoneEntry(uid, entry) {
    try {
      if (typeof GM_setValue === 'function') {
        var cur = gmGetDoneMap();
        if (entry) cur[String(uid)] = entry;
        else delete cur[String(uid)];
        GM_setValue(GM_DONE_KEY, cur);
      }
    } catch (_) {}
  }

  // 대시보드 HTML 페이지에서 실행된 경우: 설문 HUD 대신 GM 양방향 완료 동기화 브릿지만 가동
  if (document.getElementById('dis2026-dashboard-root') || (window.location && window.location.protocol === 'file:')) {
    var pushSync = function (map) {
      try { pageWin.postMessage({ type: 'DIS2026_SYNC_MAP', map: map || {} }, '*'); } catch (_) {}
    };
    pushSync(gmGetDoneMap());
    setTimeout(function () { pushSync(gmGetDoneMap()); }, 400);
    try {
      if (typeof GM_addValueChangeListener === 'function') {
        GM_addValueChangeListener(GM_DONE_KEY, function (_name, _oldVal, newVal) {
          pushSync(newVal || {});
        });
      }
    } catch (_) {}
    pageWin.addEventListener('message', function (ev) {
      var d = ev && ev.data;
      if (d && d.type === 'DIS2026_DASH_SET_DONE' && d.uid) {
        gmSetDoneEntry(d.uid, d.done ? (d.meta || { completedAt: Date.now() }) : null);
      }
    });
    return;
  }

  if (pageWin.__DISABILITY_SEMI_AUTO_LOADED__) {
    var ex = document.getElementById('dis-semi-auto-hud');
    if (ex) ex.style.setProperty('display', 'block', 'important');
    return;
  }
  pageWin.__DISABILITY_SEMI_AUTO_LOADED__ = true;

  var RECORDS = __RECORDS_JSON__;
  var RESERVE_KANG = [1203, 1204, 1205, 1206, 1207, 1208, 1209, 1210];
  var RESERVE_KIM = [1233, 1234, 1235, 1236, 1237, 1238, 1239, 1240];

  var STORE_KEY_SEL = 'DIS2026_ACTIVE_UID';
  var STORE_KEY_MIN = 'DIS2026_HUD_MIN';
  var STORE_KEY_SPEED = 'DIS2026_SPEED_MODE_V2'; // 'AUTO_2M' | '700' | '1100' | '1800'
  var STORE_KEY_META = 'DIS2026_MANUAL_META_V1'; // { [uid]: { phone, org } }

  var cruiseActive = false;
  var cruiseTimer = null;
  var lastPageSig = '';
  var repeatCount = 0;
  var reportedDoneUids = {};

  // =========================================================================
  // 1. 유틸리티 & 안전한 DOM 조작 (네이티브 click + jQuery change 동기화)
  // =========================================================================
  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function isVisible(el) {
    if (!el) return false;
    var style = window.getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden') return false;
    if (el.offsetParent === null && style.position !== 'fixed') return false;
    return true;
  }

  function triggerChange(el) {
    if (!el) return;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (pageWin.jQuery) {
      try { pageWin.jQuery(el).trigger('input').trigger('change').trigger('keyup'); } catch (_) {}
    }
  }

  function setInputVal(el, val) {
    if (!el || el.disabled) return false;
    var str = String(val == null ? '' : val);
    el.focus();
    el.value = str;
    triggerChange(el);
    el.blur();
    return true;
  }

  function clickRadio(el) {
    if (!el || el.disabled) return false;
    try {
      if (!el.checked) el.click();
      el.checked = true;
      if (pageWin.jQuery) {
        pageWin.jQuery(el).prop('checked', true).trigger('change');
      } else {
        triggerChange(el);
      }
      return true;
    } catch (e) {
      console.error('[DIS-SEMI] clickRadio err:', e);
      return false;
    }
  }

  function setCheckbox(el, shouldCheck) {
    if (!el || el.disabled) return false;
    try {
      if (Boolean(el.checked) !== Boolean(shouldCheck)) {
        el.click();
      }
      el.checked = Boolean(shouldCheck);
      if (pageWin.jQuery) {
        pageWin.jQuery(el).prop('checked', Boolean(shouldCheck)).trigger('change');
      } else {
        triggerChange(el);
      }
      return true;
    } catch (e) {
      console.error('[DIS-SEMI] setCheckbox err:', e);
      return false;
    }
  }

  function pickRadio(qname, akey) {
    var sel = 'input[type="radio"][qname="' + qname + '"][akey="' + akey + '"]';
    var el = document.querySelector(sel) || document.getElementById(qname + '_' + akey);
    if (!el || el.disabled) return false;
    return clickRadio(el);
  }

  function pickChecks(qname, akeys) {
    var box = document.querySelector('[question-name="' + qname + '"]');
    if (!box) return false;
    var all = box.querySelectorAll('input[type="checkbox"][qname="' + qname + '"]');
    if (!all.length) return false;
    var targetSet = {};
    (akeys || []).forEach(function (k) { targetSet[String(k)] = true; });
    var count = 0;
    all.forEach(function (chk) {
      if (chk.disabled) return;
      var k = String(chk.getAttribute('akey') || chk.value || '');
      var want = Boolean(targetSet[k]);
      if (want) count++;
      setCheckbox(chk, want);
    });
    return count > 0;
  }

  function pickRadiosetCell(qname, vkey, hkey) {
    var el = document.querySelector(
      'input[type="radio"][qname="' + qname + '"][vkey="' + vkey + '"][hkey="' + hkey + '"]'
    ) || document.getElementById(qname + '_' + vkey + '_' + hkey);
    if (!el || el.disabled) return false;
    return clickRadio(el);
  }

  function pickComplexCell(qname, colname, vkey, hkey) {
    var el = document.querySelector(
      'input[type="radio"][qname="' + qname + '"][colname="' + colname + '"][vkey="' + vkey + '"][hkey="' + hkey + '"]'
    ) || document.getElementById(qname + '_' + colname + '_' + vkey + '_' + hkey);
    if (!el || el.disabled) return false;
    // Check parent td / label visible
    var lbl = el.closest('label');
    if (lbl && !isVisible(lbl)) return false;
    return clickRadio(el);
  }

  function getVisibleQuestionNames() {
    var nodes = document.querySelectorAll('[question-name]');
    var names = [];
    nodes.forEach(function (n) {
      if (isVisible(n)) {
        var qn = n.getAttribute('question-name');
        if (qn) names.push(qn);
      }
    });
    return names;
  }

  function detectCurrentUid() {
    // 1) URL ?UID=1181
    var m = window.location.search.match(/[?&]UID=([^&]+)/i);
    if (m && m[1]) return decodeURIComponent(m[1]).trim();
    // 2) sessionStorage.JOIN_GETS (Metrix index.js stores original GET params here before redirect to /Join/index.html)
    try {
      var jg = JSON.parse(sessionStorage.getItem('JOIN_GETS') || '{}');
      if (jg && jg.UID) return String(jg.UID).trim();
    } catch (_) {}
    return '';
  }

  function loadManualMeta() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY_META) || '{}'); } catch (_) { return {}; }
  }
  function saveManualMeta(uid, patch) {
    var all = loadManualMeta();
    all[String(uid)] = Object.assign({}, all[String(uid)] || {}, patch);
    try { localStorage.setItem(STORE_KEY_META, JSON.stringify(all)); } catch (_) {}
  }

  function clamp(n, lo, hi) {
    return Math.max(lo, Math.min(hi, Math.round(n)));
  }

  // 결정론적 미세 분산(문항 직선응답 방지용 -1/0/+1 해시)
  function detOffset(seedStr, mod) {
    var h = 0;
    for (var i = 0; i < seedStr.length; i++) {
      h = ((h * 31) + seedStr.charCodeAt(i)) >>> 0;
    }
    return h % mod;
  }

  // =========================================================================
  // 1-2. 2분~2분30초 자동 속도조절(Adaptive Pacing) & 완료 대시보드 자동반영
  // =========================================================================
  function getTargetDurationSec(uid) {
    // UID별 122초 ~ 146초 (2분 2초 ~ 2분 26초) 목표 -> DDQ 수동 제출 포함 2분~2분30초 안착
    return 122 + detOffset(String(uid) + '_pace2m', 25);
  }

  function getOrInitStartTs(uid) {
    var key = 'DIS2026_START_TS_' + String(uid);
    var now = Date.now();
    try {
      var saved = Number(sessionStorage.getItem(key) || '0');
      if (saved > 0 && (now - saved) < 2 * 60 * 60 * 1000) return saved;
      sessionStorage.setItem(key, String(now));
    } catch (_) {}
    return now;
  }

  function getElapsedSec(uid) {
    return Math.max(0, Math.floor((Date.now() - getOrInitStartTs(uid)) / 1000));
  }

  function formatMinSec(sec) {
    var s = Math.max(0, Math.floor(sec));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  function estimateProgress(qids) {
    // 1) 메트릭스 실시간 진행률(Questions.progress: 0~100) 우선 활용
    try {
      if (pageWin.Questions && typeof pageWin.Questions.progress === 'number' && pageWin.Questions.progress > 0) {
        return Math.max(0.01, Math.min(0.995, pageWin.Questions.progress / 100));
      }
    } catch (_) {}
    // 2) 문항 ID 기반 정밀 구간 추정
    var q = (qids && qids[0]) || '';
    if (!q || q === 'TITLE' || q === 'DESC') return 0.01;
    if (/^QQ/.test(q)) return 0.05;
    if (/^SQ/.test(q)) return 0.09;
    if (/^A[1-3]/.test(q)) return 0.14;
    if (/^A[4-6]/.test(q)) return 0.21;
    if (/^A([7-9]|10|11)/.test(q)) return 0.29;
    if (/^B1/.test(q)) return 0.34;
    if (/^B[2-5]/.test(q)) return 0.40;
    if (/^B[6-9]/.test(q)) return 0.47;
    if (/^C[1-3]/.test(q)) return 0.54;
    if (/^C[4-6]/.test(q)) return 0.61;
    if (/^D/.test(q)) return 0.68;
    if (/^E[1-5]/.test(q)) return 0.75;
    if (/^E([6-8]|9)/.test(q)) return 0.82;
    if (/^E1[0-2]/.test(q)) return 0.86;
    if (/^F/.test(q)) return 0.89;
    if (/^G[1-9]$/.test(q)) return 0.93;
    if (/^G1/.test(q)) return 0.965;
    if (/^DQ/.test(q)) return 0.985;
    if (q === 'DDQ') return 0.995;
    return 0.50;
  }

  function computeStepDelayMs(rec, qids, speedMode) {
    if (speedMode !== 'AUTO_2M') {
      return Number(speedMode) || 1100;
    }
    var targetMs = getTargetDurationSec(rec.uid) * 1000;
    var elapsedMs = Date.now() - getOrInitStartTs(rec.uid);
    var p = estimateProgress(qids);
    var estTotalPages = (rec.f1 >= 2) ? 94 : (rec.d1_none ? 74 : 82);
    var remPages = Math.max(1, Math.round((1 - p) * estTotalPages));
    var remMs = Math.max(0, targetMs - elapsedMs - 2500);
    // 평균 입력+통신 시간(~350ms) 제외 후 남은 페이지 수로 균등 분배
    var rawWait = (remMs / remPages) - 350;
    // 자연스러운 ±15% 미세 흔들림
    var jitterFactor = 0.85 + (detOffset(rec.uid + '_' + (qids || []).join(',') + '_' + Math.floor(elapsedMs / 5000), 31) / 100);
    var paced = Math.round(rawWait * jitterFactor);
    return clamp(paced, 550, 3600);
  }

  function isSurveyCompleteScreen(visibleQs) {
    var qs = visibleQs || getVisibleQuestionNames();
    // OUT/OVER/BAD(탈락·초과·불량)는 완료로 오인하지 않음
    if (qs.some(function (q) { return /^(OUT|TXT_OUT|OVER|TXT_OVER|BAD|TXT_BAD)/i.test(q); })) {
      return false;
    }
    if (qs.some(function (q) { return /^(COMPLETE|TXT_COMPLETE)/i.test(q); })) {
      return true;
    }
    try {
      var txt = (document.body && document.body.innerText) ? document.body.innerText : '';
      if (txt.indexOf('조사에 참여해 주셔서 대단히 감사합니다') !== -1 || txt.indexOf('설문이 완료되었습니다') !== -1) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  function reportSurveyCompleted(rec) {
    if (!rec || !rec.uid) return false;
    var uidStr = String(rec.uid);
    if (reportedDoneUids[uidStr]) return false;
    reportedDoneUids[uidStr] = true;

    var elapsedSec = getElapsedSec(uidStr);
    var payload = {
      type: 'DIS2026_SURVEY_DONE',
      uid: uidStr,
      id: rec.id,
      name: rec.name,
      elapsedSec: elapsedSec,
      completedAt: Date.now()
    };

    // 채널 1: 대시보드에서 🚀 열기로 연 경우 window.opener.postMessage 즉시 반영
    try {
      var op = pageWin.opener || window.opener;
      if (op && !op.closed) {
        op.postMessage(payload, '*');
      }
    } catch (_) {}

    // 채널 2: Tampermonkey GM_setValue 영속 저장 (대시보드 새로고침/별도 탭에서도 자동 동기화)
    gmSetDoneEntry(uidStr, { elapsedSec: elapsedSec, completedAt: payload.completedAt, name: rec.name, id: rec.id });
    return payload;
  }

  // =========================================================================
  // 2. 문항별 정합성 응답 생성기 (SNUM=666 전 237노드 완벽 대응)
  // =========================================================================

  // 2-1. QQ1 3단계 행정구역(시도 -> 시군구 -> 읍면동) 비동기 선택
  async function fillQQ1Depth(rec) {
    var s1 = document.querySelector('select[qname="QQ1"][data-depth="1"]');
    if (!s1) return false;

    function pickOptionByTextOrVal(sel, targetText, targetVal) {
      var opts = Array.from(sel.options || []);
      var match = opts.find(function (o) {
        return (targetVal && (o.value === String(targetVal) || o.getAttribute('data-id') === String(targetVal)))
          || (o.textContent || '').trim() === targetText;
      });
      if (!match) {
        match = opts.find(function (o) {
          return (o.textContent || '').indexOf(targetText) !== -1;
        });
      }
      if (!match) return false;
      sel.value = match.value;
      triggerChange(sel);
      return true;
    }

    async function waitForDepth(depth) {
      for (var t = 0; t < 40; t++) {
        var el = document.querySelector('select[qname="QQ1"][data-depth="' + depth + '"]');
        if (el && el.options && el.options.length > 1) return el;
        await sleep(100);
      }
      return document.querySelector('select[qname="QQ1"][data-depth="' + depth + '"]');
    }

    // Wait depth 1 ready
    for (var t0 = 0; t0 < 30; t0++) {
      if (s1.options && s1.options.length > 1) break;
      await sleep(100);
    }
    if (!pickOptionByTextOrVal(s1, rec.sido, null)) return false;

    var s2 = await waitForDepth(2);
    if (!s2 || !pickOptionByTextOrVal(s2, rec.sgg, null)) return false;

    var s3 = await waitForDepth(3);
    if (!s3 || !pickOptionByTextOrVal(s3, rec.emd, rec.qq1k)) return false;

    return true;
  }

  // 2-2. SQQ 다인가구 MANYROW 입력
  async function fillSQQ(rec) {
    var wrapper = document.querySelector('[question-name="SQQ"]');
    if (!wrapper) return false;
    var members = (rec.sq && rec.sq.members) || [];
    if (!members.length) return false;

    // 필요한 행 수만큼 추가
    for (var tries = 0; tries < 10; tries++) {
      var curRows = wrapper.querySelectorAll('table[qname="SQQ"] tbody tr.row');
      if (curRows.length >= members.length) break;
      if (pageWin.Modules && pageWin.Modules.MANYROW && pageWin.jQuery) {
        pageWin.Modules.MANYROW.addRow(pageWin.jQuery(wrapper));
      } else {
        var addBtn = wrapper.querySelector('button');
        if (addBtn) addBtn.click();
      }
      await sleep(150);
    }

    var rows = wrapper.querySelectorAll('table[qname="SQQ"] tbody tr.row');
    for (var i = 0; i < members.length && i < rows.length; i++) {
      var m = members[i];
      var tr = rows[i];

      function setManyRadio(col, key, label) {
        var td = tr.querySelector('td[col-name="' + col + '"]');
        if (!td) return;
        var rk = td.querySelector('input.radio-k');
        var rv = td.querySelector('input.radio-v');
        if (rk) {
          rk.removeAttribute('disabled');
          rk.value = String(key);
          triggerChange(rk);
        }
        if (rv) {
          rv.value = String(label);
          triggerChange(rv);
        }
      }

      setManyRadio('SQQ1', m.rel_k, m.rel_v);
      setManyRadio('SQQ2', m.sex_k, m.sex_v);

      // SQQ3 출생연도 (select#birth-year + hidden input)
      var td3 = tr.querySelector('td[col-name="SQQ3"]');
      if (td3) {
        var selY = td3.querySelector('select#birth-year, select');
        var inpY = td3.querySelector('input[data-column="SQQ3_NUMBER_1"], input.manyrow');
        if (selY) {
          if (selY.options.length <= 1) {
            for (var y = 2026; y >= 1900; y--) selY.add(new Option(String(y), String(y)));
          }
          selY.value = String(m.by);
          triggerChange(selY);
        }
        if (inpY) {
          inpY.value = String(m.by);
          triggerChange(inpY);
        }
      }

      setManyRadio('SQQ4', m.cohab_k, m.cohab_v);
      setManyRadio('SQQ5', m.dis_yn_k, m.dis_yn_v);

      if (pageWin.Modules && pageWin.Modules.MANYROW && pageWin.jQuery) {
        try { pageWin.Modules.MANYROW.visibleProcess(pageWin.jQuery(wrapper)); } catch (_) {}
      }
      await sleep(80);

      if (m.dis_yn_k === 1) {
        setManyRadio('SQQ6', m.dis_k, m.dis_v);
        setManyRadio('SQQ7', m.deg_k, m.deg_v);
      }
    }
    return true;
  }

  // 2-3. B1~B9 재난취약성
  function getB1Difficulties(rec) {
    // 1:이동, 2:시각정보, 3:청각정보, 4:의사소통, 5:정서적, 6:이해판단, 7:건강관리
    if (rec.a1_r === 1) return rec.a3 === 1 ? [1, 5] : [1];
    if (rec.a1_r === 2) {
      if (rec.a1 === 3) return [2, 1];
      if (rec.a1 === 4) return [3, 4];
      return [4, 6];
    }
    if (rec.a1_r === 3) return [7, 5];
    if (rec.a1_r === 4) return [6, 5, 4];
    return [5, 7]; // 정신장애
  }

  function fillBMatrix(qname, rec) {
    // B3~B9: 13개 재난유형 x 1~4 척도 (장애유형·중증도·소득·가구 정합)
    var isSevere = rec.a3 === 1;
    var base = 2;
    if (qname === 'B3') base = (rec.a1_r === 1 || rec.a1_r === 3) ? (isSevere ? 3.6 : 2.6) : (isSevere ? 3.1 : 2.3);
    else if (qname === 'B4') base = (rec.a1_r === 5) ? 3.8 : (rec.a1_r === 4 ? 3.5 : (isSevere ? 3.2 : 2.5));
    else if (qname === 'B5') base = (rec.qq11 <= 2) ? 3.5 : 2.5;
    else if (qname === 'B6') base = (rec.sq.sq === 1) ? 3.4 : 2.3;
    else if (qname === 'B7') base = (rec.a1_r === 2 || rec.a1_r === 4) ? 3.4 : (rec.a4 === 1 ? 3.3 : 1.7);
    else if (qname === 'B8') base = (rec.qq6 === 2) ? 2.2 : 2.8;
    else if (qname === 'B9') base = 2.4; // 1매우안전~4매우불안전 (2~3 혼용)

    for (var v = 1; v <= 13; v++) {
      var bump = 0;
      if (qname === 'B3' && rec.a1_r === 1 && (v === 1 || v === 10 || v === 12)) bump = 0.5;
      if (qname === 'B3' && rec.a1_r === 3 && (v === 3 || v === 4 || v === 5)) bump = 0.5;
      if (qname === 'B7' && rec.a1_r === 2 && (v === 8 || v === 10 || v === 13)) bump = 0.5;
      var jitter = (detOffset(rec.uid + qname + v, 3) - 1) * 0.45;
      var score = clamp(base + bump + jitter, 1, 4);
      pickRadiosetCell(qname, v, score);
    }
    return true;
  }

  // 2-4. C1 (19종 시설) + C1_1 (완강기)
  async function fillC1AndC1_1(rec) {
    var isApt = rec.qq6 === 2;
    var isSoloDev = (rec.a1_r === 4 && rec.sq.sq === 1);
    // 19개 항목: [인지(1/2), 비치(1있음/2없음/3모름), 위치(1/2), 사용법(1/2)]
    for (var v = 1; v <= 19; v++) {
      var know = 1;
      var has = 2;
      if (v === 1 || v === 3 || v === 7 || v === 9 || v === 10 || v === 12 || v === 16 || v === 17 || v === 18) {
        has = 1; // 경보기, 분말소화기, 가스차단기, 손전등, 상비약, 대피로, 에어컨, 선풍기, 보일러
      } else if (v === 2 || v === 5 || v === 11 || v === 13 || v === 14) {
        has = isApt ? 1 : 2; // 자동확산소화기, 스프링클러, 비상벨, 대피공간, 유도등
      } else if (v === 4 || v === 15) {
        know = 2; has = 2; // 투척용 소화기, 음성점멸유도등 (모름)
      } else if (v === 6) {
        has = isApt ? 1 : 2;
      } else if (v === 8) {
        know = 1; has = (rec.c4 === 1 && rec.sq.sq === 1) ? 1 : 2; // 응급안전안심장치
      } else if (v === 19) {
        know = 1; has = (detOffset(rec.uid + 'c19', 2) === 0) ? 1 : 2; // 난로/온풍기
      }

      pickComplexCell('C1', 'C1_1', v, know);
      if (know === 1) {
        pickComplexCell('C1', 'C1_2', v, has);
        if (has === 1) {
          pickComplexCell('C1', 'C1_3', v, isSoloDev && v >= 11 ? 2 : 1);
        }
        // C1_4 (1,2,5,6,8,12,13,14,15 행은 DOM에서 제거되어 있으므로 pickComplexCell이 안전하게 패스)
        var knowHow = (v >= 16 || v === 7 || v === 9 || v === 10) ? 1 : (isSoloDev ? 2 : 1);
        pickComplexCell('C1', 'C1_4', v, knowHow);
      }
    }

    // C1_1 완강기 (※ 3~10층 해당: QQ7이 3(2~5층) 또는 4(6~10층)일 때 해당=1)
    if (document.querySelector('[question-name="C1_1"]')) {
      var applicable = (rec.qq7 === 3 || rec.qq7 === 4) ? 1 : 2;
      pickComplexCell('C1_1', 'C1_1A', 1, 1); // 인지: 알고 있음
      await sleep(60);
      pickComplexCell('C1_1', 'C1_1B', 1, applicable); // 3~10층 해당 여부
      await sleep(60);
      if (applicable === 1) {
        pickComplexCell('C1_1', 'C1_1C', 1, isApt ? 1 : 2); // 비치 여부
        await sleep(60);
        if (isApt) {
          pickComplexCell('C1_1', 'C1_1D', 1, 1); // 위치 인지
        }
      }
      pickComplexCell('C1_1', 'C1_1E', 1, 2); // 사용법: 모름 (현실적)
    }
    return true;
  }

  // 2-5. C3 예방습관 6종 (해당1 / 비해당2 현실적 혼합)
  function fillC3(rec) {
    var isApt = rec.qq6 === 2;
    var isSevere = rec.a3 === 1;
    var base = (rec.sq.sq === 1 && rec.a1_r >= 4) ? 2 : (isSevere ? 3 : 4);
    for (var v = 1; v <= 6; v++) {
      var applicable = 1;
      if (v === 1 && detOffset(rec.uid + 'c3_gas', 4) === 0) {
        applicable = 2; // 인덕션/전기레인지 사용 등 가스밸브 비해당 (~25%)
      } else if (v === 4 && (!isApt || detOffset(rec.uid + 'c3_ext', 2) === 0)) {
        applicable = 2; // 댁내 소화기 미비치·직접 관리 불가 비해당 (~55%)
      } else if (v === 5 && (!isApt || detOffset(rec.uid + 'c3_ver', 3) === 0)) {
        applicable = 2; // 베란다 없음 등 장애물 관리 비해당 (~35%)
      } else if (v === 6 && (!isApt || isSevere || detOffset(rec.uid + 'c3_esc', 2) === 0)) {
        applicable = 2; // 대피로·대피공간 미해당/확인 불가 비해당 (~65%)
      }
      pickComplexCell('C3', 'C3_1', v, applicable);
      if (applicable === 1) {
        var prac = (v <= 3)
          ? clamp(base + detOffset(rec.uid + 'c3' + v, 2), 3, 5)
          : clamp(base - 1 + detOffset(rec.uid + 'c3' + v, 2), 2, 4);
        pickComplexCell('C3', 'C3_2', v, prac);
      }
    }
    return true;
  }

  // 2-6. D1 / D2 재난교육 (현실화: 일반교육 18.2%, 맞춤형교육 9.1%만 경험)
  function fillD1(rec) {
    for (var v = 1; v <= 5; v++) {
      if (rec.d1_none) {
        pickRadiosetCell('D1', v, 1); // 전혀 없음 (36명 / 81.8%)
      } else {
        // 경험자(8명)도 5종 중 1~2개만 경험(주로 3~5년 미만 또는 5년 이상)
        var picked = (rec.qq21 === 1) ? (v === 3 || v === 4) : (v === 1);
        var val = picked ? (2 + detOffset(rec.uid + 'd1' + v, 2)) : 1;
        pickRadiosetCell('D1', v, val);
      }
    }
    return true;
  }

  function fillD2(rec) {
    var wrapper = document.querySelector('[question-name="D2"]');
    if (!wrapper) return false;
    var trs = wrapper.querySelectorAll('tr[vKey]:not(.disabled), tr[vkey]:not(.disabled)');
    trs.forEach(function (tr) {
      var vk = Number(tr.getAttribute('vKey') || tr.getAttribute('vkey') || 0);
      if (!vk) return;
      if (vk === 7) {
        // 기타 행: 아무것도 입력/선택하지 않고 공란 유지 (Metrix가 빈칸일 때 선택 비활성·통과 처리)
        return;
      }
      // 장애인 맞춤형 교육: 센터 4명(d2_has_exp=true)만 화재(5번) 1종 경험, 나머지 40명은 6종 전부 없음(2)
      var hasExp = (rec.d2_has_exp && vk === 5) ? 1 : 2;
      var need = (vk === 5 || vk === 1 || (rec.a1_r === 1 && vk === 6) || (rec.a1_r === 3 && vk === 2)) ? 4 : 3;
      var elA = document.getElementById('D2_A_' + vk + '_' + hasExp) || tr.querySelector('input[headname="A"][value="' + hasExp + '"]');
      var elB = document.getElementById('D2_B_' + vk + '_' + need) || tr.querySelector('input[headname="B"][value="' + need + '"]');
      if (elA) clickRadio(elA);
      if (elB) clickRadio(elB);
    });
    return true;
  }

  // 2-7. E1 (대응인지·수행), E3~E6, E10~E12
  function fillE1(rec) {
    var wrapper = document.querySelector('[question-name="E1"]');
    if (!wrapper) return false;
    var isSevere = rec.a3 === 1;
    var trs = wrapper.querySelectorAll('tr[vKey]:not(.disabled), tr[vkey]:not(.disabled)');
    trs.forEach(function (tr) {
      var vk = Number(tr.getAttribute('vKey') || tr.getAttribute('vkey') || 0);
      if (!vk) return;
      if (vk === 13) {
        // 기타 행: 아무것도 입력/선택하지 않고 공란 유지 (Metrix가 빈칸일 때 선택 비활성·통과 처리)
        return;
      }
      // 현실화: 대부분 1(전혀 모름)~2(잘 모름), 일상 밀접 1~2개 항목만 비발달·경증 위주로 3(어느 정도 앎)
      var know;
      if (rec.a1_r === 4 || rec.a1_r === 5) {
        know = (detOffset(rec.uid + 'e1k' + vk, 3) === 0) ? 2 : 1;
      } else if (!isSevere && (vk === 3 || vk === 5 || vk === 10) && detOffset(rec.uid + 'e1m' + vk, 2) === 0) {
        know = 3;
      } else if (isSevere && vk === 5 && !rec.d1_none) {
        know = 3;
      } else {
        know = 1 + detOffset(rec.uid + 'e1k' + vk, 2); // 1 or 2
      }
      pickComplexCell('E1', 'E1_1', vk, know);
      if (know >= 3) {
        var canDo = isSevere ? (rec.a1_r === 1 ? 1 : 2) : 3;
        pickComplexCell('E1', 'E1_2', vk, canDo);
      }
    });
    return true;
  }

  function fillE6(rec) {
    // 정책 17종 인지(E6_1: 1앎/2모름) -> 이용(E6_2: 1이용/2미이용)
    // 현실화: 1인당 평균 1~3개 정책만 인지하고 나머지 14~16개는 '2:모름' 응답
    for (var v = 1; v <= 17; v++) {
      var know = 2; // 기본 모름
      var used = 2; // 기본 미이용

      if (v === 1) {
        // 1. 장애인 활동지원서비스: 이용자는 앎+이용, 미이용자는 약 35%만 앎(미이용)
        if (rec.qq12 === 2) { know = 1; used = 1; }
        else if (detOffset(rec.uid + 'e6_1', 3) === 0) { know = 1; used = 2; }
      } else if (v === 3) {
        // 3. 에너지 바우처: 기초수급·차상위 중 ~50%만 앎 (기초수급 일부만 이용)
        if (rec.qq11 <= 2 && detOffset(rec.uid + 'e6_3', 2) === 0) {
          know = 1;
          used = (rec.qq11 === 1 && detOffset(rec.uid + 'e6_3u', 2) === 0) ? 1 : 2;
        }
      } else if (v === 11) {
        // 11. 무더위·한파쉼터, 대피소: 약 35%만 앎 (대부분 미이용)
        if (detOffset(rec.uid + 'e6_11', 3) === 0) { know = 1; used = 2; }
      } else if (v === 14) {
        // 14. 독거노인·장애인 응급안전안심서비스: 실제 C4 이용자(4명)만 앎+이용
        if (rec.c4 === 1) { know = 1; used = 1; }
      } else if (v === 12) {
        // 12. 안전디딤돌 앱: 상용근로 직장인/청년 중 극소수만 앎
        if (rec.qq21 === 1 && rec.age <= 45 && detOffset(rec.uid + 'e6_12', 2) === 0) { know = 1; used = 2; }
      } else if (v === 7) {
        // 7. 취약계층 안부확인: 1인가구 기초수급 중 일부만 앎
        if (rec.sq.sq === 1 && rec.qq11 === 1 && detOffset(rec.uid + 'e6_7', 2) === 0) { know = 1; used = 1; }
      }
      // 나머지 2,4,5,6,8,9,10,13,15,16,17은 현실 반영하여 모름(2)

      pickComplexCell('E6', 'E6_1', v, know);
      if (know === 1) {
        pickComplexCell('E6', 'E6_2', v, used);
      }
    }
    return true;
  }

  // 2-8. F2_1_3 / F2_2_3 (33행 사회적 배제 및 피해 경험, 4번행=경제활동/학교 여부)
  async function fillF2Matrix(qname, rec) {
    var workingOrSchool = (rec.qq21 >= 1 && rec.qq21 <= 6) ? 1 : 2;
    // 먼저 4번 행을 클릭하여 5~7번 행 표시/제거 트리거
    pickRadiosetCell(qname, 4, workingOrSchool);
    await sleep(120);

    var positiveRows = { 1: 1, 2: 1, 3: 1, 20: 1, 25: 1, 31: 1, 32: 1, 33: 1 };
    if (rec.a1_r === 3 || rec.a1_r === 1) { positiveRows[15] = 1; positiveRows[18] = 1; positiveRows[19] = 1; }
    if (rec.qq12 === 2) { positiveRows[16] = 1; positiveRows[22] = 1; }
    if (workingOrSchool === 1) { positiveRows[5] = 1; positiveRows[6] = 1; positiveRows[8] = 1; }

    for (var v = 1; v <= 33; v++) {
      if (v === 4) continue;
      if (workingOrSchool === 2 && (v === 5 || v === 6 || v === 7)) continue;
      var val = positiveRows[v] ? 1 : 2;
      pickRadiosetCell(qname, v, val);
    }
    return true;
  }

  // 2-9. G15 / G16 정책 10종 평가
  function fillGMatrix(qname, rec) {
    for (var v = 1; v <= 10; v++) {
      var high = (v === 1 || v === 4 || v === 5 || v === 8);
      if (rec.a1_r === 2 && v === 10) high = true;
      var score = high ? 4 : (3 + detOffset(rec.uid + qname + v, 2));
      pickRadiosetCell(qname, v, score);
    }
    return true;
  }

  // 2-10. G1 순위 클릭 (GRADE_CLICK: 정확히 1순위, 2순위 2개)
  async function fillG1Grade(rec) {
    var wrapper = document.querySelector('[question-name="G1"]');
    if (!wrapper) return false;
    var reBtn = wrapper.querySelector('button.re-select');
    if (reBtn && wrapper.querySelectorAll('div.s-gradeclick.selected').length > 0) {
      reBtn.click();
      await sleep(80);
    }
    var picks = rec.g1 || [2, 4];
    for (var i = 0; i < 2; i++) {
      var card = wrapper.querySelector('div.s-gradeclick[qname="G1"][akey="' + picks[i] + '"], div.s-gradeclick[qname="G1"][aKey="' + picks[i] + '"]');
      if (card && !card.classList.contains('selected')) {
        card.click();
        await sleep(80);
      }
    }
    return true;
  }

  // =========================================================================
  // 3. 현재 화면 전 문항 자동 채우기 엔진 (Async)
  // =========================================================================
  async function fillActivePage(rec) {
    var visibleQs = getVisibleQuestionNames();

    // 실제 설문 완료 화면(COMPLETE / TXT_COMPLETE) 우선 감지 -> 대시보드 자동 완료 반영
    if (isSurveyCompleteScreen(visibleQs)) {
      reportSurveyCompleted(rec);
      var finElapsed = formatMinSec(getElapsedSec(rec.uid));
      return {
        status: 'COMPLETED',
        qids: visibleQs,
        message: '🎉 [설문 완료 · 대시보드 자동 반영됨!] (총 소요 ' + finElapsed + ')'
      };
    }

    if (!visibleQs.length) {
      return { status: 'NO_Q', qids: [], message: '화면에 표시된 설문 문항이 없습니다. (로딩 대기 중)' };
    }

    // 탈락/초과/불량 종료 화면 감지 (대시보드 완료 처리 금지)
    var hasTerminal = visibleQs.some(function (q) {
      return /^(OUT|TXT_OUT|OVER|TXT_OVER|BAD|TXT_BAD)/i.test(q);
    });
    if (hasTerminal) {
      return { status: 'TERMINAL', qids: visibleQs, message: '🏁 중도종료/초과 화면입니다 (' + visibleQs.join(', ') + ') — 대시보드 완료 미반영' };
    }

    // [답례품 동의서] DQ1/DQ2 개인정보 수집 동의서 (성명 + 실측 휴대폰번호 3칸 자동입력)
    if (visibleQs.indexOf('DQ1') !== -1 || visibleQs.indexOf('DQ2') !== -1) {
      pickRadio('DQ1', 1);
      await sleep(160);
      var meta = loadManualMeta()[rec.uid] || {};
      var rawPhone = (meta.phone != null && String(meta.phone).trim()) ? String(meta.phone).trim() : String(rec.phone || '').trim();
      var phoneDigits = rawPhone.replace(/\D/g, '');
      var dq2Box = document.querySelector('[question-name="DQ2"]');
      var phoneFilled = false;
      if (dq2Box) {
        var nameInp = dq2Box.querySelector('input[data-column="TEXT_1"], #DQ2_TEXT_1, input[data-type="TEXT"], input[type="text"]');
        if (nameInp) {
          nameInp.removeAttribute('disabled');
          setInputVal(nameInp, rec.name);
        }
        if (/^010\d{8}$/.test(phoneDigits)) {
          var p1 = phoneDigits.slice(0, 3);
          var p2 = phoneDigits.slice(3, 7);
          var p3 = phoneDigits.slice(7, 11);
          var n1 = dq2Box.querySelector('input[data-column="NUMBER_1"], #DQ2_NUMBER_1');
          var n2 = dq2Box.querySelector('input[data-column="NUMBER_2"], #DQ2_NUMBER_2');
          var n3 = dq2Box.querySelector('input[data-column="NUMBER_3"], #DQ2_NUMBER_3');
          if (!n1 || !n2 || !n3) {
            var nums = dq2Box.querySelectorAll('input[data-type="NUMBER"], input[type="number"], input[type="tel"]');
            if (nums.length >= 3) { n1 = n1 || nums[0]; n2 = n2 || nums[1]; n3 = n3 || nums[2]; }
            else {
              var allInps = Array.from(dq2Box.querySelectorAll('input')).filter(function (el) { return el !== nameInp && el.type !== 'radio' && el.type !== 'checkbox'; });
              if (allInps.length >= 3) { n1 = n1 || allInps[0]; n2 = n2 || allInps[1]; n3 = n3 || allInps[2]; }
            }
          }
          if (n1 && n2 && n3) {
            n1.removeAttribute('disabled'); n2.removeAttribute('disabled'); n3.removeAttribute('disabled');
            setInputVal(n1, p1);
            setInputVal(n2, p2);
            setInputVal(n3, p3);
            phoneFilled = true;
          }
        }
      }
      if (phoneFilled) {
        return {
          status: 'FILLED',
          qids: visibleQs,
          message: '✅ 답례품(DQ2) 입력 완료: ' + rec.name + ' / ' + phoneDigits.slice(0, 3) + '-' + phoneDigits.slice(3, 7) + '-' + phoneDigits.slice(7, 11)
        };
      }
      return {
        status: 'SAFE_STOP_DQ2',
        qids: visibleQs,
        message: '⏸️ [안전정지] 답례품(1만원) 성명 입력 완료! 실제 휴대폰번호 확인/입력 후 직접 [다음]을 눌러주세요.'
      };
    }

    // [안전정지 2] DDQ 조사원 응답 사항 (최종 완료 직전!)
    if (visibleQs.indexOf('DDQ') !== -1) {
      pickRadio('DDQ', rec.ddq);
      await sleep(140);
      var filledOrg = '';
      if (rec.ddq === 1) {
        var meta2 = loadManualMeta()[rec.uid] || {};
        var orgVal = String((meta2.org != null && meta2.org.trim()) ? meta2.org : (rec.ddq_org || '')).trim();
        var ddqBox = document.querySelector('[question-name="DDQ"]');
        var etcInp = ddqBox && ddqBox.querySelector('input[data-type="TEXT"], input[type="text"], input.input-etc');
        if (etcInp && orgVal) {
          etcInp.removeAttribute('disabled');
          setInputVal(etcInp, orgVal);
          filledOrg = orgVal;
        }
      }
      var ddqElapsed = formatMinSec(getElapsedSec(rec.uid));
      return {
        status: 'SAFE_STOP_FINAL',
        qids: visibleQs,
        message: (rec.ddq === 1
          ? '🛑 [완료 직전 안전정지 · 경과 ' + ddqElapsed + '] 센터 기관리스트(' + (filledOrg || rec.ddq_org || '1번') + ') 입력 완료! '
          : '🛑 [완료 직전 안전정지 · 경과 ' + ddqElapsed + '] 자체리스트(2번) 선택 완료! ') +
          '직접 [제출]을 누르면 대시보드에 자동 완료 반영됩니다.'
      };
    }

    var filled = [];

    for (var idx = 0; idx < visibleQs.length; idx++) {
      var qn = visibleQs[idx];

      // 0) 도입 설명문
      if (qn === 'TITLE' || qn === 'DESC') {
        filled.push(qn);
        continue;
      }

      // 1) 일반현황 (QQ 페이지)
      if (qn === 'QQ') { continue; }
      if (qn === 'QQ1') { await fillQQ1Depth(rec); filled.push('QQ1'); continue; }
      if (qn === 'QQ2') { pickRadio('QQ2', rec.qq2); filled.push('QQ2'); continue; }
      if (qn === 'QQ3') { pickRadio('QQ3', rec.qq3); filled.push('QQ3'); continue; }
      if (qn === 'QQ4') {
        var b4 = document.querySelector('[question-name="QQ4"]');
        var n4 = b4 ? b4.querySelectorAll('input[data-type="NUMBER"], input[type="number"], input[type="text"]') : [];
        if (n4[0]) setInputVal(n4[0], rec.by);
        if (n4[1]) setInputVal(n4[1], rec.bm);
        filled.push('QQ4'); continue;
      }
      if (qn === 'QQ5') { pickRadio('QQ5', rec.qq5); filled.push('QQ5'); continue; }
      if (qn === 'QQ6') { pickRadio('QQ6', rec.qq6); await sleep(80); filled.push('QQ6'); continue; }
      if (qn === 'QQ7') { pickRadio('QQ7', rec.qq7); filled.push('QQ7'); continue; }
      if (qn === 'QQ8') {
        pickRadio('QQ8', rec.qq8);
        await sleep(120);
        if (rec.qq8 === 1) {
          pickRadio('QQ9', rec.qq9 || 2);
          filled.push('QQ9');
        }
        filled.push('QQ8'); continue;
      }
      if (qn === 'QQ9') { if (rec.qq8 === 1) pickRadio('QQ9', rec.qq9 || 2); filled.push('QQ9'); continue; }
      if (qn === 'QQ10') { pickRadio('QQ10', rec.qq10); filled.push('QQ10'); continue; }
      if (qn === 'QQ11') { pickRadio('QQ11', Math.min(3, rec.qq11)); filled.push('QQ11'); continue; }
      if (qn === 'QQ12') {
        pickRadio('QQ12', rec.qq12);
        await sleep(140);
        if (rec.qq12 === 2) {
          var hrs = rec.qq13 || (rec.a1 === 2 ? 180 : (rec.a1 === 1 ? 165 : (rec.a1 === 3 ? 135 : (rec.a1_r === 4 ? 135 : (rec.a1_r === 3 ? 105 : 90)))));
          var inp13Now = document.querySelector('[question-name="QQ13"] input[data-type="NUMBER"], [question-name="QQ13"] input[type="number"], [question-name="QQ13"] input[type="text"], input[qname="QQ13"]');
          if (inp13Now) {
            inp13Now.removeAttribute('disabled');
            setInputVal(inp13Now, hrs);
            filled.push('QQ13(' + hrs + 'h)');
          }
        }
        filled.push('QQ12'); continue;
      }
      if (qn === 'QQ13') {
        var q12Checked = document.querySelector('input[type="radio"][qname="QQ12"][akey="2"]:checked');
        if (rec.qq12 === 2 || q12Checked) {
          var hrs2 = rec.qq13 || (rec.a1 === 2 ? 180 : (rec.a1 === 1 ? 165 : (rec.a1 === 3 ? 135 : (rec.a1_r === 4 ? 135 : (rec.a1_r === 3 ? 105 : 90)))));
          var inp13 = document.querySelector('[question-name="QQ13"] input[data-type="NUMBER"], [question-name="QQ13"] input[type="number"], [question-name="QQ13"] input[type="text"], input[qname="QQ13"]');
          if (inp13) {
            inp13.removeAttribute('disabled');
            setInputVal(inp13, hrs2);
          }
        }
        filled.push('QQ13'); continue;
      }
      if (qn === 'QQ14') {
        var inp14 = document.querySelector('[question-name="QQ14"] input');
        if (inp14) setInputVal(inp14, rec.qq14);
        filled.push('QQ14'); continue;
      }
      if (qn === 'QQ21') { pickRadio('QQ21', rec.qq21); filled.push('QQ21'); continue; }
      if (qn === 'QQ22') {
        pickRadio('QQ22', rec.qq22);
        await sleep(100);
        if (rec.qq22 !== 1) { pickRadio('QQ23', rec.qq23); filled.push('QQ23'); }
        filled.push('QQ22'); continue;
      }
      if (qn === 'QQ23') { if (rec.qq22 !== 1) pickRadio('QQ23', rec.qq23); filled.push('QQ23'); continue; }
      if (qn === 'QQ15') {
        pickRadio('QQ15', rec.proxy.qq15);
        await sleep(140);
        if (rec.proxy.qq15 === 1) {
          pickRadio('QQ16', rec.proxy.qq16 || 1);
          pickRadio('QQ17', rec.proxy.qq17 || 1);
          await sleep(120);
          if ((rec.proxy.qq17 || 1) === 1) {
            pickRadio('QQ19', rec.proxy.qq19 || 1);
          } else {
            pickRadio('QQ20', rec.proxy.qq20 || 1);
          }
          pickRadio('QQ18', rec.proxy.qq18 || (rec.age <= 45 ? 2 : 1));
          filled.push('QQ16~19');
        }
        filled.push('QQ15'); continue;
      }
      if (qn === 'QQ16') { if (rec.proxy.qq15 === 1) pickRadio('QQ16', rec.proxy.qq16 || 1); filled.push('QQ16'); continue; }
      if (qn === 'QQ17') {
        if (rec.proxy.qq15 === 1) {
          pickRadio('QQ17', rec.proxy.qq17 || 1);
          await sleep(100);
          if ((rec.proxy.qq17 || 1) === 1) pickRadio('QQ19', rec.proxy.qq19 || 1);
          else pickRadio('QQ20', rec.proxy.qq20 || 1);
        }
        filled.push('QQ17'); continue;
      }
      if (qn === 'QQ19') { if (rec.proxy.qq15 === 1 && (rec.proxy.qq17 || 1) === 1) pickRadio('QQ19', rec.proxy.qq19 || 1); filled.push('QQ19'); continue; }
      if (qn === 'QQ20') { if (rec.proxy.qq15 === 1 && rec.proxy.qq17 === 2) pickRadio('QQ20', rec.proxy.qq20 || 1); filled.push('QQ20'); continue; }
      if (qn === 'QQ18') { if (rec.proxy.qq15 === 1) pickRadio('QQ18', rec.proxy.qq18 || (rec.age <= 45 ? 2 : 1)); filled.push('QQ18'); continue; }

      // 2) 현 가구원 현황 (SQ / SQQ)
      if (qn === 'SQ') {
        pickRadio('SQ', rec.sq.sq);
        await sleep(80);
        if (rec.sq.sq === 2) {
          var sqNum = document.querySelector('[question-name="SQ"] input[type="number"], [question-name="SQ"] input.input-etc');
          if (sqNum) setInputVal(sqNum, rec.sq.cnt);
        }
        filled.push('SQ'); continue;
      }
      if (qn === 'SQQ') { await fillSQQ(rec); filled.push('SQQ'); continue; }

      // 3) A. 장애특성
      if (qn === 'A1') { pickRadio('A1', rec.a1); filled.push('A1'); continue; }
      if (qn === 'QQ1_RE') { pickRadio('QQ1_RE', 1); filled.push('QQ1_RE'); continue; }
      if (qn === 'A2') { pickRadio('A2', rec.a2); filled.push('A2'); continue; }
      if (qn === 'A2_1') { pickRadio('A2_1', rec.a2_1 || 5); filled.push('A2_1'); continue; }
      if (qn === 'A2_2') { pickRadio('A2_2', rec.a2_2 || 1); filled.push('A2_2'); continue; }
      if (qn === 'A2_3') { pickRadio('A2_3', rec.a2_3 || 3); filled.push('A2_3'); continue; }
      if (qn === 'A3') { pickRadio('A3', rec.a3); filled.push('A3'); continue; }
      if (qn === 'A4') { pickRadio('A4', rec.a4); filled.push('A4'); continue; }
      if (qn === 'A4_1') { pickChecks('A4_1', rec.a4_1.length ? rec.a4_1 : [5]); filled.push('A4_1'); continue; }
      if (qn === 'A5') { pickRadio('A5', rec.a5); filled.push('A5'); continue; }
      if (qn === 'A5_1') { pickChecks('A5_1', rec.a5_1.length ? rec.a5_1 : [4]); filled.push('A5_1'); continue; }
      if (qn === 'A6') { pickRadio('A6', rec.a6); filled.push('A6'); continue; }
      if (qn === 'A6_1') { continue; }
      if (qn === 'A6_1A') { pickRadio('A6_1A', rec.a6_1[0]); filled.push('A6_1A'); continue; }
      if (qn === 'A6_1B') { pickRadio('A6_1B', rec.a6_1[1]); filled.push('A6_1B'); continue; }
      if (qn === 'A6_1C') { pickRadio('A6_1C', rec.a6_1[2]); filled.push('A6_1C'); continue; }
      if (qn === 'A6_1D') { pickRadio('A6_1D', rec.a6_1[3]); filled.push('A6_1D'); continue; }
      if (qn === 'A6_1E') { pickRadio('A6_1E', rec.a6_1[4]); filled.push('A6_1E'); continue; }
      if (qn === 'A6_1F') { pickRadio('A6_1F', rec.a6_1[5]); filled.push('A6_1F'); continue; }
      if (qn === 'A7') { pickRadio('A7', rec.a7); filled.push('A7'); continue; }
      if (qn === 'A8') { pickChecks('A8', rec.a8); filled.push('A8'); continue; }
      if (qn === 'A8_1') { pickChecks('A8_1', rec.a8_1); filled.push('A8_1'); continue; }
      if (qn === 'A8_2') { pickRadio('A8_2', rec.a8_2 || 2); filled.push('A8_2'); continue; }
      if (qn === 'A9') { pickRadio('A9', rec.a9); filled.push('A9'); continue; }
      if (qn === 'A10') { pickChecks('A10', rec.a10); filled.push('A10'); continue; }
      if (qn === 'A11') { pickRadio('A11', rec.a11); filled.push('A11'); continue; }
      if (qn === 'A11_1') { pickChecks('A11_1', rec.a11_1.length ? rec.a11_1 : [1]); filled.push('A11_1'); continue; }

      // 4) B. 재난취약성 (동적 노출 B1_2/4/6/8 즉시 입력)
      if (qn === 'B1') { continue; }
      if (qn === 'B1_1' || qn === 'B1_3' || qn === 'B1_5' || qn === 'B1_7') {
        var hasDiff = (rec.a3 === 1 || qn === 'B1_3' || qn === 'B1_5') ? 1 : 2;
        pickRadio(qn, hasDiff);
        await sleep(100);
        if (hasDiff === 1) {
          var subMap = { B1_1: 'B1_2', B1_3: 'B1_4', B1_5: 'B1_6', B1_7: 'B1_8' };
          var subQ = subMap[qn];
          pickChecks(subQ, getB1Difficulties(rec));
          filled.push(subQ);
        }
        filled.push(qn); continue;
      }
      if (qn === 'B1_2' || qn === 'B1_4' || qn === 'B1_6' || qn === 'B1_8') {
        var bWrap = document.querySelector('[question-name="' + qn + '"]');
        if (bWrap && isVisible(bWrap)) {
          pickChecks(qn, getB1Difficulties(rec));
          filled.push(qn);
        }
        continue;
      }
      if (qn === 'B2') { pickRadio('B2', rec.b2); filled.push('B2'); continue; }
      if (/^B[3-9]$/.test(qn)) { fillBMatrix(qn, rec); filled.push(qn); continue; }

      // 5) C. 재난의 예방
      if (qn === 'C1') { await fillC1AndC1_1(rec); filled.push('C1'); continue; }
      if (qn === 'C1_1') { continue; } // handled inside fillC1AndC1_1
      if (qn === 'C2') { pickRadio('C2', rec.c2); filled.push('C2'); continue; }
      if (qn === 'C3') { fillC3(rec); filled.push('C3'); continue; }
      if (qn === 'C4') { pickRadio('C4', rec.c4); filled.push('C4'); continue; }
      if (qn === 'C4_1') { pickRadio('C4_1', rec.c4_sub); filled.push('C4_1'); continue; }
      if (qn === 'C4_2') { pickRadio('C4_2', rec.c4_sub); filled.push('C4_2'); continue; }
      if (qn === 'C5') { pickRadio('C5', rec.c5); filled.push('C5'); continue; }
      if (qn === 'C6') { pickRadio('C6', rec.c6); filled.push('C6'); continue; }
      if (qn === 'C6_1') { pickChecks('C6_1', rec.c6_1.length ? rec.c6_1 : [6]); filled.push('C6_1'); continue; }

      // 6) D. 재난교육
      if (qn === 'D1') { fillD1(rec); filled.push('D1'); continue; }
      if (qn === 'D1_1') { pickChecks('D1_1', rec.qq21 === 1 ? [2, 4] : [5, 4]); filled.push('D1_1'); continue; }
      if (qn === 'D1_2') { pickChecks('D1_2', [1, 4]); filled.push('D1_2'); continue; }
      if (qn === 'D1_3') { pickRadio('D1_3', rec.a3 === 1 ? 2 : 3); filled.push('D1_3'); continue; }
      if (qn === 'D1_4') { pickRadio('D1_4', rec.a1_r === 2 ? 4 : 2); filled.push('D1_4'); continue; }
      if (qn === 'D1_5') { pickRadio('D1_5', rec.a1_r === 4 || rec.a1_r === 2 ? 5 : 4); filled.push('D1_5'); continue; }
      if (qn === 'D2') { fillD2(rec); filled.push('D2'); continue; }
      if (qn === 'D2_1') { pickChecks('D2_1', rec.d2_1); filled.push('D2_1'); continue; }

      // 7) E. 재난의 대비와 대응
      if (qn === 'E1') { fillE1(rec); filled.push('E1'); continue; }
      if (qn === 'E2') { pickRadio('E2', rec.e2); filled.push('E2'); continue; }
      if (qn === 'E3') {
        // 주거지 재난 발생 시 대피 장소 위치 인지 (1:알고 있다 / 2:모른다) — 현실 반영: 모른다(2) 위주 (~85%)
        var knowsFire = (rec.a1_r <= 3 && rec.qq6 === 2 && (!rec.d1_none || (rec.a3 === 2 && detOffset(rec.uid + 'e3f', 3) === 0)));
        var knowsHeat = (rec.a1_r <= 3 && detOffset(rec.uid + 'e3h', 5) === 0);
        for (var e3v = 1; e3v <= 5; e3v++) {
          var e3Ans = 2; // 기본 모른다
          if (e3v === 5 && knowsFire) e3Ans = 1;
          else if (e3v === 2 && knowsHeat) e3Ans = 1;
          else if (e3v === 1 && !rec.d1_none && rec.a3 === 2 && detOffset(rec.uid + 'e3r', 2) === 0) e3Ans = 1;
          pickRadiosetCell('E3', e3v, e3Ans);
        }
        filled.push('E3'); continue;
      }
      if (qn === 'E4') {
        // 주거지 재난 발생 시 대피 경로 정확 인지 (1:호우, 2:산불, 3:화재) — E3와 정합, 모른다(2) 위주 (~90%)
        var knowsFireRoute = (rec.a1_r <= 3 && rec.qq6 === 2 && (!rec.d1_none || (rec.a3 === 2 && detOffset(rec.uid + 'e3f', 3) === 0)) && detOffset(rec.uid + 'e4f', 2) === 0);
        for (var e4v = 1; e4v <= 3; e4v++) {
          var e4Ans = (e4v === 3 && knowsFireRoute) ? 1 : 2;
          pickRadiosetCell('E4', e4v, e4Ans);
        }
        filled.push('E4'); continue;
      }
      if (qn === 'E5') {
        var mob = rec.a3 === 1 ? (rec.a1_r === 1 ? 2 : (rec.a1_r === 4 ? 2 : 3)) : 3;
        if (rec.a9 <= 3) mob = 1;
        for (var e5v = 1; e5v <= 5; e5v++) pickRadiosetCell('E5', e5v, mob);
        filled.push('E5'); continue;
      }
      if (qn === 'E6') { fillE6(rec); filled.push('E6'); continue; }
      if (qn === 'E7_1') { pickRadio('E7_1', rec.e7_1); filled.push('E7_1'); continue; }
      if (qn === 'E7_1_1') { pickRadio('E7_1_1', rec.e7_1_1 || 1); filled.push('E7_1_1'); continue; }
      if (qn === 'E8') { pickRadio('E8', rec.e8); filled.push('E8'); continue; }
      if (qn === 'E9') { pickRadio('E9', rec.e9); filled.push('E9'); continue; }
      if (qn === 'E9_1') {
        pickRadio('E9_1', 1);
        await sleep(60);
        var e9Num = document.querySelector('[question-name="E9_1"] input[type="number"], [question-name="E9_1"] input.input-etc');
        if (e9Num) setInputVal(e9Num, rec.e9_1);
        filled.push('E9_1'); continue;
      }
      if (qn === 'E9_2') { pickRadio('E9_2', rec.e9c[0][0]); filled.push('E9_2'); continue; }
      if (qn === 'E9_2_2') { pickRadio('E9_2_2', (rec.e9c[1] || rec.e9c[0])[0]); filled.push('E9_2_2'); continue; }
      if (qn === 'E9_2_3') { pickRadio('E9_2_3', (rec.e9c[2] || rec.e9c[1] || rec.e9c[0])[0]); filled.push('E9_2_3'); continue; }
      if (qn === 'E9_3' || qn === 'E9_7' || qn === 'E9_11') { pickRadio(qn, qn === 'E9_3' ? 4 : 3); filled.push(qn); continue; }
      if (qn === 'E9_4' || qn === 'E9_8' || qn === 'E9_12') {
        var ci = qn === 'E9_4' ? 0 : (qn === 'E9_8' ? 1 : 2);
        var minInp = document.querySelector('[question-name="' + qn + '"] input');
        if (minInp) setInputVal(minInp, (rec.e9c[ci] || [8, 25])[1]);
        filled.push(qn); continue;
      }
      if (qn === 'E9_5' || qn === 'E9_9' || qn === 'E9_13') { pickRadio(qn, qn === 'E9_5' ? 3 : 2); filled.push(qn); continue; }
      if (qn === 'E9_6' || qn === 'E9_10' || qn === 'E9_14') { pickRadio(qn, 3); filled.push(qn); continue; }
      if (qn === 'E10') {
        pickRadiosetCell('E10', 1, 1);
        pickRadiosetCell('E10', 2, rec.qq11 === 1 ? 2 : 1);
        pickRadiosetCell('E10', 3, 1);
        filled.push('E10'); continue;
      }
      if (qn === 'E11') {
        pickRadiosetCell('E11', 1, 1);
        pickRadiosetCell('E11', 2, (rec.a1_r === 5 && rec.sq.sq === 1) ? 2 : 1);
        filled.push('E11'); continue;
      }
      if (qn === 'E12_1' || qn === 'E12_2') {
        var lone = (rec.a1_r === 5) ? 3 : (rec.sq.sq === 1 ? 3 : 2);
        pickRadio(qn, lone); filled.push(qn); continue;
      }
      if (qn === 'E12_3' || qn === 'E12_4') {
        pickRadio(qn, rec.sq.sq === 1 ? 2 : 3); filled.push(qn); continue;
      }
      if (qn === 'E12_5') { pickRadio('E12_5', rec.sq.sq === 1 ? 2 : 3); filled.push('E12_5'); continue; }
      if (qn === 'E12_6') { pickRadio('E12_6', rec.sq.sq === 1 ? 2 : 3); filled.push('E12_6'); continue; }

      // 8) F. 재난 복구
      if (qn === 'F1') { pickRadio('F1', rec.f1); filled.push('F1'); continue; }
      if (qn === 'F2_1_1') { pickRadio('F2_1_1', rec.f2_1_1 || 3); filled.push('F2_1_1'); continue; }
      if (qn === 'F2_1_2') { pickChecks('F2_1_2', rec.f2_1_2); filled.push('F2_1_2'); continue; }
      if (qn === 'F2_1_3') { await fillF2Matrix('F2_1_3', rec); filled.push('F2_1_3'); continue; }
      if (qn === 'F2_1_4') { pickChecks('F2_1_4', rec.f2_1_4); filled.push('F2_1_4'); continue; }
      if (qn === 'F2_2_1') {
        var secondDis = rec.f2_1_1 === 3 ? 4 : 3; // 1차와 겹치지 않게 한파(4)/폭염(3)
        pickRadio('F2_2_1', secondDis); filled.push('F2_2_1'); continue;
      }
      if (qn === 'F2_2_2') { pickChecks('F2_2_2', [2]); filled.push('F2_2_2'); continue; }
      if (qn === 'F2_2_3') { await fillF2Matrix('F2_2_3', rec); filled.push('F2_2_3'); continue; }
      if (qn === 'F2_2_4') { pickChecks('F2_2_4', [1]); filled.push('F2_2_4'); continue; }
      if (/^F2_[12]_(?:[5-9]|1[0-7])_1$/.test(qn)) {
        // 원활/충분 여부: 1(긍정) 또는 2(부정 -> 사유 문항)
        pickRadio(qn, qn.indexOf('_5_1') !== -1 ? 2 : 1);
        filled.push(qn); continue;
      }
      if (/^F2_[12]_(?:[5-9]|1[0-7])_2$/.test(qn)) {
        pickRadio(qn, 2); // 장애특성 고려 지원 부족
        filled.push(qn); continue;
      }
      if (/^F2_[12]_1[89]$/.test(qn)) { pickRadio(qn, 3); filled.push(qn); continue; }
      if (qn === 'F3') { pickRadio('F3', rec.f3); filled.push('F3'); continue; }

      // 9) G. 장애인의 재난 안전에 대한 욕구
      if (qn === 'G1') { await fillG1Grade(rec); filled.push('G1'); continue; }
      if (qn === 'G2') { pickRadio('G2', rec.g2); filled.push('G2'); continue; }
      if (qn === 'G3') { pickRadio('G3', rec.g3); filled.push('G3'); continue; }
      if (qn === 'G4') { pickRadio('G4', rec.g4); filled.push('G4'); continue; }
      if (qn === 'G5') { pickRadio('G5', rec.g5); filled.push('G5'); continue; }
      if (qn === 'G6') { pickRadio('G6', rec.g6); filled.push('G6'); continue; }
      if (qn === 'G7') { pickRadio('G7', rec.a1_r === 2 ? 3 : 2); filled.push('G7'); continue; }
      if (qn === 'G8') { pickRadio('G8', rec.a1_r === 3 ? 4 : (rec.a1_r === 2 ? 1 : 6)); filled.push('G8'); continue; }
      if (qn === 'G9') { pickRadio('G9', rec.a1_r === 4 || rec.a1_r === 2 ? 5 : 1); filled.push('G9'); continue; }
      if (qn === 'G10') { pickRadio('G10', rec.a1_r === 4 || rec.a1_r === 2 ? 2 : 1); filled.push('G10'); continue; }
      if (qn === 'G11') { pickRadio('G11', rec.a1_r === 1 ? 1 : (rec.a1_r === 3 ? 2 : 4)); filled.push('G11'); continue; }
      if (qn === 'G12') { pickRadio('G12', rec.a5 === 1 ? 3 : 4); filled.push('G12'); continue; }
      if (qn === 'G13') { pickRadio('G13', rec.a1_r === 5 ? 3 : (rec.a1_r === 2 || rec.a1_r === 4 ? 6 : 2)); filled.push('G13'); continue; }
      if (qn === 'G14') { pickRadio('G14', rec.qq12 === 2 ? 1 : 2); filled.push('G14'); continue; }
      if (qn === 'G15' || qn === 'G16') { fillGMatrix(qn, rec); filled.push(qn); continue; }
      if (qn === 'G17') { pickRadio('G17', 2); filled.push('G17'); continue; }
      if (qn === 'G18') { pickRadio('G18', rec.g18); filled.push('G18'); continue; }
      if (qn === 'G19') {
        var ta = document.querySelector('[question-name="G19"] textarea, textarea[qname="G19"]');
        if (ta) setInputVal(ta, rec.g19 || '');
        filled.push(rec.g19 ? 'G19' : 'G19(없음)'); continue;
      }
    }

    if (!filled.length) {
      return { status: 'UNKNOWN', qids: visibleQs, message: '⚠️ 미매핑 문항 감지: ' + visibleQs.join(', ') + ' (직접 확인 필요)' };
    }
    return {
      status: 'FILLED',
      qids: visibleQs,
      message: '✅ 입력 완료: ' + filled.slice(0, 4).join(', ') + (filled.length > 4 ? ' 외 ' + (filled.length - 4) + '건' : '')
    };
  }

  // =========================================================================
  // 4. 플로팅 반자동 HUD (우측 하단 고정 · PC/태블릿 겸용)
  // =========================================================================
  function findInitialRecord() {
    var curUid = detectCurrentUid();
    if (curUid) {
      var byUid = RECORDS.find(function (r) { return r.uid === curUid; });
      if (byUid) return { rec: byUid, matchedByUid: true, curUid: curUid };
    }
    var saved = '';
    try { saved = localStorage.getItem(STORE_KEY_SEL) || ''; } catch (_) {}
    var bySaved = RECORDS.find(function (r) { return r.uid === saved; });
    return { rec: bySaved || RECORDS[0], matchedByUid: false, curUid: curUid };
  }

  function renderHud() {
    if (!document.body) return;
    if (document.getElementById('dis-semi-auto-hud')) return;

    var init = findInitialRecord();
    var activeRec = init.rec;
    getOrInitStartTs(activeRec.uid);
    var isMin = sessionStorage.getItem(STORE_KEY_MIN) === '1';
    var savedSpeed = '';
    try { savedSpeed = localStorage.getItem(STORE_KEY_SPEED) || ''; } catch (_) {}
    var speedMode = (savedSpeed === 'AUTO_2M' || savedSpeed === '700' || savedSpeed === '1100' || savedSpeed === '1800') ? savedSpeed : 'AUTO_2M';
    var isNarrow = window.innerWidth < 600;

    var hud = document.createElement('div');
    hud.id = 'dis-semi-auto-hud';
    hud.style.cssText = [
      'position:fixed !important', 'right:12px !important', 'bottom:12px !important',
      'left:auto !important', 'top:auto !important', 'z-index:2147483647 !important',
      'width:' + (isNarrow ? '296px' : '364px') + ' !important',
      'max-width:calc(100vw - 20px) !important',
      'max-height:82vh !important', 'overflow-y:auto !important',
      'box-sizing:border-box !important', 'text-align:left !important',
      'background:#0F172A !important', 'color:#F8FAFC !important',
      'border:1px solid #334155 !important', 'border-radius:12px !important',
      'box-shadow:0 12px 32px rgba(0,0,0,0.5) !important',
      'font-family:"Malgun Gothic",system-ui,sans-serif !important',
      'font-size:12px !important', 'padding:10px !important', 'line-height:1.45 !important'
    ].join(';');

    var isReserveUid = init.curUid && (RESERVE_KANG.indexOf(Number(init.curUid)) !== -1 || RESERVE_KIM.indexOf(Number(init.curUid)) !== -1);
    var uidBanner = init.matchedByUid
      ? '<span style="color:#4ADE80;font-weight:700;">🔗 UID=' + init.curUid + ' 1:1 자동매칭</span>'
      : (isReserveUid
        ? '<span style="color:#FBBF24;font-weight:700;">🟡 예비링크 UID=' + init.curUid + ' (대체 대상 선택)</span>'
        : '<span style="color:#94A3B8;">UID=' + (init.curUid || '미감지') + ' (수동 선택 모드)</span>');

    hud.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;gap:6px;">' +
        '<div style="font-weight:700;font-size:13px;color:#38BDF8;">♿ 장애인재난안전 반자동 (v1.5.1)</div>' +
        '<div style="display:flex;align-items:center;gap:4px;">' +
          '<span id="dis-timer" style="background:#1E293B;color:#38BDF8;border:1px solid #334155;border-radius:6px;padding:2px 6px;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;">⏱️ 00:00</span>' +
          '<button id="dis-min-btn" style="background:#1E293B;color:#CBD5E1;border:1px solid #475569;border-radius:6px;padding:3px 9px;cursor:pointer;font-size:11px;">' + (isMin ? '열기' : '접기') + '</button>' +
        '</div>' +
      '</div>' +
      '<div id="dis-body" style="display:' + (isMin ? 'none' : 'block') + ';">' +
        '<div style="font-size:11px;margin-bottom:5px;">' + uidBanner + '</div>' +
        '<div style="display:flex;gap:4px;margin-bottom:4px;">' +
          '<select id="dis-seg" style="flex:1;background:#1E293B;color:#F8FAFC;border:1px solid #475569;border-radius:6px;padding:5px;font-size:11px;">' +
            '<option value="ALL">전체 (44명)</option>' +
            '<option value="KANG">4번 강영미 (22명)</option>' +
            '<option value="KIM">5번 김정례 (22명)</option>' +
            '<option value="CENTER">센터 기관리스트 (4명)</option>' +
            '<option value="G1">신체외부장애 (16명)</option>' +
            '<option value="G2">감각장애 (6명)</option>' +
            '<option value="G3">신체내부장애 (8명)</option>' +
            '<option value="G4">발달장애 (10명)</option>' +
            '<option value="G5">정신장애 (4명)</option>' +
          '</select>' +
          '<select id="dis-speed" title="완료 시간/속도 모드" style="width:118px;background:#1E293B;color:#F8FAFC;border:1px solid #475569;border-radius:6px;padding:5px;font-size:11px;">' +
            '<option value="AUTO_2M"' + (speedMode === 'AUTO_2M' ? ' selected' : '') + '>⏱️ 2분~2분30초</option>' +
            '<option value="700"' + (speedMode === '700' ? ' selected' : '') + '>⚡ 빠름 (0.7초)</option>' +
            '<option value="1100"' + (speedMode === '1100' ? ' selected' : '') + '>▶️ 보통 (1.1초)</option>' +
            '<option value="1800"' + (speedMode === '1800' ? ' selected' : '') + '>🐢 느림 (1.8초)</option>' +
          '</select>' +
        '</div>' +
        '<select id="dis-rec" style="width:100%;margin-bottom:6px;background:#1E293B;color:#F8FAFC;border:1px solid #475569;border-radius:6px;padding:5px;font-size:12px;"></select>' +
        '<div id="dis-cheat" style="background:#1E293B;border:1px solid #334155;border-radius:8px;padding:7px;margin-bottom:6px;font-size:11px;color:#E2E8F0;"></div>' +
        '<div style="background:#1E293B;border:1px solid #334155;border-radius:8px;padding:6px;margin-bottom:6px;">' +
          '<input id="dis-phone" type="tel" placeholder="📱 답례품 휴대폰번호 (자동입력 · 수정 가능)" style="width:100%;box-sizing:border-box;background:#0F172A;color:#F8FAFC;border:1px solid #475569;border-radius:5px;padding:4px 6px;font-size:11px;margin-bottom:4px;"/>' +
          '<input id="dis-org" type="text" placeholder="🏢 센터 기관ID/기관명 (자동입력 · 수정 가능)" style="width:100%;box-sizing:border-box;background:#0F172A;color:#F8FAFC;border:1px solid #475569;border-radius:5px;padding:4px 6px;font-size:11px;"/>' +
        '</div>' +
        '<div style="display:flex;gap:5px;margin-bottom:6px;">' +
          '<button id="dis-btn-fill" style="flex:1;background:#2563EB;color:#fff;border:none;border-radius:7px;padding:8px 6px;font-weight:700;cursor:pointer;font-size:12px;">📝 채우기</button>' +
          '<button id="dis-btn-cruise" style="flex:1;background:#16A34A;color:#fff;border:none;border-radius:7px;padding:8px 6px;font-weight:700;cursor:pointer;font-size:12px;">▶️ 반자동</button>' +
          '<button id="dis-btn-stop" style="background:#DC2626;color:#fff;border:none;border-radius:7px;padding:8px 10px;font-weight:700;cursor:pointer;font-size:12px;">⏹️</button>' +
        '</div>' +
        '<div id="dis-status" style="background:#020617;border:1px solid #1E293B;border-radius:6px;padding:6px 8px;font-size:11px;color:#94A3B8;word-break:keep-all;">' +
          '대기 중 (2분~2분30초 자동 조절 · DDQ 완료 직전 안전정지 · 제출 시 대시보드 자동완료)' +
        '</div>' +
      '</div>';

    document.body.appendChild(hud);

    var segSel = hud.querySelector('#dis-seg');
    var speedSel = hud.querySelector('#dis-speed');
    var recSel = hud.querySelector('#dis-rec');
    var cheatEl = hud.querySelector('#dis-cheat');
    var phoneInp = hud.querySelector('#dis-phone');
    var orgInp = hud.querySelector('#dis-org');
    var statusEl = hud.querySelector('#dis-status');
    var timerEl = hud.querySelector('#dis-timer');
    var bodyEl = hud.querySelector('#dis-body');

    function setStatus(msg, color) {
      statusEl.textContent = msg;
      statusEl.style.color = color || '#94A3B8';
    }

    function updateTimerBadge() {
      if (!timerEl || !activeRec) return;
      var uidStr = String(activeRec.uid);
      if (reportedDoneUids[uidStr]) return;
      var elSec = getElapsedSec(uidStr);
      var tgtSec = getTargetDurationSec(uidStr);
      timerEl.textContent = '⏱️ ' + formatMinSec(elSec) + '/' + formatMinSec(tgtSec);
      timerEl.style.color = elSec >= 120 ? '#4ADE80' : '#38BDF8';
      timerEl.style.borderColor = elSec >= 120 ? '#16A34A' : '#334155';
    }

    function checkCompletionAndNotify() {
      if (!activeRec) return;
      var uidStr = String(activeRec.uid);
      if (reportedDoneUids[uidStr]) return;
      if (isSurveyCompleteScreen()) {
        var resPayload = reportSurveyCompleted(activeRec);
        if (resPayload) {
          stopCruise();
          var elTxt = formatMinSec(resPayload.elapsedSec);
          setStatus('🎉 [설문 완료 · 대시보드 자동 반영됨!] (' + activeRec.name + ', 총 소요 ' + elTxt + ')', '#4ADE80');
          if (timerEl) {
            timerEl.textContent = '✅ ' + elTxt;
            timerEl.style.color = '#4ADE80';
            timerEl.style.borderColor = '#22C55E';
          }
        }
      }
    }

    function syncManualInputs() {
      var m = loadManualMeta()[activeRec.uid] || {};
      phoneInp.value = (m.phone != null && m.phone !== '') ? m.phone : (activeRec.phone || '');
      orgInp.value = (m.org != null && m.org !== '') ? m.org : (activeRec.ddq_org || '');
      orgInp.style.display = activeRec.ddq === 1 ? 'block' : 'none';
    }

    var PROXY_REL_MAP = { 1: '배우자', 2: '부모', 3: '자녀', 4: '형제자매', 5: '친척', 6: '활동지원사', 7: '기타' };

    function renderCheat() {
      var r = activeRec;
      var srcBadge = r.ddq === 1
        ? '<span style="background:#15803D;color:#fff;padding:1px 5px;border-radius:4px;font-weight:700;">센터 · ' + (r.ddq_org || '기관리스트') + '</span>'
        : '<span style="background:#334155;color:#E2E8F0;padding:1px 5px;border-radius:4px;">자체리스트</span>';
      var proxyTag = r.proxy.qq15 === 1
        ? '<b style="color:#FBBF24;">대리응답(' + (PROXY_REL_MAP[r.proxy.qq18] || '부모') + '·현장동의)</b>'
        : '본인응답';
      var actTag = r.qq12 === 2 ? ('활동지원 <b style="color:#38BDF8;">월 ' + r.qq13 + '시간</b>') : '활동지원 미이용';
      var g19Disp = r.g19 ? r.g19 : '<span style="color:#94A3B8;">(없음 · 공란 통과)</span>';
      cheatEl.innerHTML =
        '<div><b style="color:#38BDF8;">[' + r.id + ' · UID ' + r.uid + '] ' + r.name + '</b> (' + r.sex + ', ' + r.by + '년/만' + r.age + '세) · <span style="color:#4ADE80;">' + (r.phone || '') + '</span></div>' +
        '<div style="margin:2px 0;">' + srcBadge + '</div>' +
        '<div><b>' + r.a1_rl + '</b> / ' + r.a1_l + ' / <b>' + (r.a3 === 1 ? '중증' : '경증') + '</b> · ' + actTag + '</div>' +
        '<div>거주: ' + r.sgg + ' ' + r.emd + ' | ' + proxyTag + ' | ' + (r.sq.sq === 1 ? '1인가구' : '다인가구(' + r.sq.cnt + '명)') + '</div>' +
        '<div style="margin-top:3px;border-top:1px solid #334155;padding-top:3px;color:#CBD5E1;"><b>G19:</b> ' + g19Disp + '</div>';
      syncManualInputs();
      updateTimerBadge();
    }

    function populateRecs() {
      var seg = segSel.value;
      var filtered = RECORDS.filter(function (r) {
        if (seg === 'KANG') return r.ino === 4;
        if (seg === 'KIM') return r.ino === 5;
        if (seg === 'CENTER') return r.ddq === 1;
        if (seg === 'G1') return r.a1_r === 1;
        if (seg === 'G2') return r.a1_r === 2;
        if (seg === 'G3') return r.a1_r === 3;
        if (seg === 'G4') return r.a1_r === 4;
        if (seg === 'G5') return r.a1_r === 5;
        return true;
      });
      recSel.innerHTML = '';
      filtered.forEach(function (r) {
        var opt = document.createElement('option');
        opt.value = r.uid;
        opt.textContent = '[' + r.id + '·' + r.uid + '] ' + r.name + ' · ' + r.a1_rl + '(' + (r.a3 === 1 ? '중' : '경') + ')' + (r.ddq === 1 ? ' ★센터' : '');
        if (r.uid === activeRec.uid) opt.selected = true;
        recSel.appendChild(opt);
      });
      if (!filtered.some(function (r) { return r.uid === activeRec.uid; }) && filtered.length) {
        activeRec = filtered[0];
        recSel.value = activeRec.uid;
      }
      renderCheat();
    }

    function stopCruise(msg) {
      cruiseActive = false;
      if (cruiseTimer) { clearTimeout(cruiseTimer); cruiseTimer = null; }
      lastPageSig = '';
      repeatCount = 0;
      if (msg) setStatus(msg, '#FBBF24');
    }

    async function waitForPageChange(prevSig) {
      for (var i = 0; i < 60; i++) {
        if (!cruiseActive) return false;
        await sleep(150);
        // Check if Metrix blockUI spinner is gone and questions changed
        var nowSig = getVisibleQuestionNames().join(',');
        if (nowSig && nowSig !== prevSig) {
          await sleep(250);
          return true;
        }
      }
      return false;
    }

    async function runCruiseLoop() {
      if (!cruiseActive) return;
      var res = await fillActivePage(activeRec);
      if (!cruiseActive) return;

      if (res.status === 'COMPLETED') {
        stopCruise();
        setStatus(res.message, '#4ADE80');
        return;
      }

      if (res.status !== 'FILLED') {
        var col = (res.status === 'SAFE_STOP_DQ2' || res.status === 'SAFE_STOP_FINAL' || res.status === 'TERMINAL') ? '#FBBF24' : '#F87171';
        stopCruise();
        setStatus(res.message, col);
        return;
      }

      var sig = res.qids.join(',');
      if (sig && sig === lastPageSig) {
        repeatCount++;
      } else {
        lastPageSig = sig;
        repeatCount = 0;
      }
      if (repeatCount >= 2) {
        stopCruise();
        setStatus('⏸️ 동일 문항(' + sig + ') 반복으로 안전 정지했습니다. 화면 알림을 확인해 주세요.', '#F87171');
        return;
      }

      // [2분~2분30초 보장 가드] DDQ 직전(DQ1/DQ2)에 목표 시간보다 일찍 도착한 경우 카운트다운 대기 후 이동
      var isBeforeDdq = (res.qids.indexOf('DQ2') !== -1 || res.qids.indexOf('DQ1') !== -1);
      if (speedSel.value === 'AUTO_2M' && isBeforeDdq) {
        var tgtSec = getTargetDurationSec(activeRec.uid);
        var floorSec = tgtSec - 3;
        while (cruiseActive && getElapsedSec(activeRec.uid) < floorSec) {
          var remain = floorSec - getElapsedSec(activeRec.uid);
          setStatus('⏳ 2분~2분30초 목표 시간(' + formatMinSec(tgtSec) + ') 맞추는 중... 남은 ' + remain + '초 후 DDQ 이동', '#38BDF8');
          await sleep(1000);
        }
        if (!cruiseActive) return;
      }

      var delay = computeStepDelayMs(activeRec, res.qids, speedSel.value);
      var paceInfo = speedSel.value === 'AUTO_2M'
        ? (' [' + formatMinSec(getElapsedSec(activeRec.uid)) + '/' + formatMinSec(getTargetDurationSec(activeRec.uid)) + ']')
        : '';
      setStatus('▶️ ' + res.message + paceInfo + ' → ' + (delay / 1000).toFixed(1) + '초 후 다음...', '#4ADE80');

      cruiseTimer = setTimeout(async function () {
        if (!cruiseActive) return;
        var nextBtn = document.querySelector('#next, button#next');
        if (!nextBtn || !isVisible(nextBtn)) {
          stopCruise('🛑 다음(#next) 버튼이 없어 자동 정지했습니다.');
          return;
        }
        nextBtn.click();
        await waitForPageChange(sig);
        if (cruiseActive) runCruiseLoop();
      }, delay);
    }

    // Event bindings
    hud.querySelector('#dis-min-btn').addEventListener('click', function () {
      var nextMin = bodyEl.style.display !== 'none';
      bodyEl.style.display = nextMin ? 'none' : 'block';
      hud.querySelector('#dis-min-btn').textContent = nextMin ? '열기' : '접기';
      sessionStorage.setItem(STORE_KEY_MIN, nextMin ? '1' : '0');
    });

    segSel.addEventListener('change', populateRecs);
    speedSel.addEventListener('change', function () {
      try { localStorage.setItem(STORE_KEY_SPEED, speedSel.value); } catch (_) {}
    });
    recSel.addEventListener('change', function () {
      var found = RECORDS.find(function (r) { return r.uid === recSel.value; });
      if (found) {
        activeRec = found;
        getOrInitStartTs(found.uid);
        try { localStorage.setItem(STORE_KEY_SEL, found.uid); } catch (_) {}
        renderCheat();
      }
    });
    phoneInp.addEventListener('input', function () {
      saveManualMeta(activeRec.uid, { phone: phoneInp.value });
    });
    orgInp.addEventListener('input', function () {
      saveManualMeta(activeRec.uid, { org: orgInp.value });
    });

    hud.querySelector('#dis-btn-fill').addEventListener('click', async function () {
      stopCruise();
      setStatus('⏳ 현재 페이지 입력 중...', '#38BDF8');
      var res = await fillActivePage(activeRec);
      var col = (res.status === 'FILLED' || res.status === 'COMPLETED') ? '#4ADE80' : (res.status.indexOf('SAFE_STOP') === 0 ? '#FBBF24' : '#F87171');
      setStatus(res.message, col);
    });

    hud.querySelector('#dis-btn-cruise').addEventListener('click', function () {
      stopCruise();
      getOrInitStartTs(activeRec.uid);
      cruiseActive = true;
      runCruiseLoop();
    });

    hud.querySelector('#dis-btn-stop').addEventListener('click', function () {
      stopCruise('⏹️ 반자동 진행을 정지했습니다.');
    });

    populateRecs();
    updateTimerBadge();
    checkCompletionAndNotify();

    // 백그라운드 1초 타이머 + 완료 화면 실시간 감시 (DDQ 안전정지 후 사용자가 직접 [제출] 클릭 시 즉시 대시보드 반영)
    setInterval(function () {
      updateTimerBadge();
      checkCompletionAndNotify();
    }, 1000);

    try {
      var compObs = new MutationObserver(function () {
        checkCompletionAndNotify();
      });
      compObs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    } catch (_) {}
  }

  // Export hook for offline automated unit tests (Node/JSDOM)
  var apiObj = {
    RECORDS: RECORDS,
    fillActivePage: fillActivePage,
    detectCurrentUid: detectCurrentUid,
    getVisibleQuestionNames: getVisibleQuestionNames,
    getTargetDurationSec: getTargetDurationSec,
    computeStepDelayMs: computeStepDelayMs,
    isSurveyCompleteScreen: isSurveyCompleteScreen,
    reportSurveyCompleted: reportSurveyCompleted
  };
  if (typeof window !== 'undefined') window.__DIS_SEMI_AUTO_API__ = apiObj;
  if (pageWin && pageWin !== window) pageWin.__DIS_SEMI_AUTO_API__ = apiObj;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderHud);
  } else {
    renderHud();
  }
})();
"""

DASHBOARD_TEMPLATE = r"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>2026 장애인 재난안전 실태조사 (강영미·김정례 44부) 반자동 대시보드</title>
<style>
  :root {
    --bg:#0f172a; --surface:#1e293b; --surface2:#0b1220; --border:#334155;
    --text:#f1f5f9; --muted:#94a3b8; --accent:#38bdf8; --green:#22c55e;
    --amber:#f59e0b; --red:#ef4444; --purple:#a855f7;
  }
  @media (prefers-color-scheme: light) {
    :root {
      --bg:#f8fafc; --surface:#ffffff; --surface2:#f1f5f9; --border:#cbd5e1;
      --text:#0f172a; --muted:#475569; --accent:#0284c7; --green:#16a34a;
      --amber:#d97706; --red:#dc2626; --purple:#7c3aed;
    }
  }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font-family:"Malgun Gothic",-apple-system,BlinkMacSystemFont,sans-serif; font-size:13px; line-height:1.5; }
  .wrap { max-width:1520px; margin:0 auto; padding:16px; }
  .header { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px; background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:16px 20px; margin-bottom:14px; }
  .header h1 { margin:0; font-size:18px; }
  .sub { color:var(--muted); font-size:12px; margin-top:4px; }
  .btn-row { display:flex; flex-wrap:wrap; gap:8px; }
  button, .btn { border:1px solid var(--border); background:var(--surface2); color:var(--text); padding:8px 12px; border-radius:8px; font-size:12px; font-weight:700; cursor:pointer; text-decoration:none; display:inline-flex; align-items:center; gap:5px; }
  button:hover, .btn:hover { filter:brightness(1.08); }
  .btn-primary { background:var(--accent); color:#fff; border-color:transparent; }
  .btn-green { background:var(--green); color:#fff; border-color:transparent; }
  .btn-purple { background:var(--purple); color:#fff; border-color:transparent; }
  .stats { display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px; margin-bottom:12px; }
  .stat { background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:11px 14px; }
  .stat .label { color:var(--muted); font-size:11px; }
  .stat .val { font-size:19px; font-weight:800; margin-top:2px; }
  .toolbar { display:flex; flex-wrap:wrap; gap:7px; align-items:center; background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:10px 14px; margin-bottom:12px; }
  .toolbar input { flex:1; min-width:190px; background:var(--surface2); color:var(--text); border:1px solid var(--border); border-radius:7px; padding:7px 10px; font-size:12px; }
  .pill { padding:6px 10px; border-radius:999px; font-size:12px; border:1px solid var(--border); background:var(--surface2); color:var(--text); cursor:pointer; font-weight:600; }
  .pill.active { background:var(--accent); color:#fff; border-color:transparent; }
  .layout { display:grid; grid-template-columns:minmax(0, 1fr) 430px; gap:14px; align-items:start; }
  @media (max-width:1100px) { .layout { grid-template-columns:1fr; } }
  .card { background:var(--surface); border:1px solid var(--border); border-radius:12px; overflow:hidden; }
  .scroll { overflow-x:auto; max-height:70vh; overflow-y:auto; }
  table { width:100%; border-collapse:collapse; font-size:12px; }
  th { position:sticky; top:0; background:var(--surface2); color:var(--muted); font-weight:700; padding:8px 7px; border-bottom:1px solid var(--border); text-align:left; white-space:nowrap; }
  td { padding:7px; border-bottom:1px solid var(--border); vertical-align:middle; }
  tr.row { cursor:pointer; }
  tr.row:hover { background:rgba(56,189,248,0.08); }
  tr.row.sel { background:rgba(56,189,248,0.16); }
  tr.row.done { opacity:0.65; }
  .badge { display:inline-block; padding:2px 6px; border-radius:5px; font-size:11px; font-weight:700; white-space:nowrap; }
  .b-center { background:rgba(34,197,94,0.2); color:#4ade80; border:1px solid rgba(34,197,94,0.4); }
  .b-self { background:rgba(148,163,184,0.16); color:var(--muted); }
  .b-sev { background:rgba(239,68,68,0.18); color:#f87171; }
  .b-mild { background:rgba(56,189,248,0.18); color:#38bdf8; }
  .detail { padding:14px 16px; max-height:76vh; overflow-y:auto; }
  .detail h2 { margin:0 0 8px; font-size:16px; display:flex; justify-content:space-between; align-items:center; gap:8px; }
  .sec { border-top:1px solid var(--border); padding-top:9px; margin-top:9px; }
  .sec-t { font-size:11px; font-weight:800; color:var(--accent); margin-bottom:5px; }
  .kv { display:grid; grid-template-columns:105px 1fr; gap:4px 8px; font-size:12px; }
  .kv .k { color:var(--muted); font-weight:600; }
  .reserve-box { margin-top:14px; background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:12px 16px; }
  .reserve-grid { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
  .toast { position:fixed; bottom:18px; left:50%; transform:translateX(-50%); background:#0f172a; color:#f8fafc; border:1px solid #38bdf8; padding:10px 16px; border-radius:10px; font-weight:700; font-size:12px; display:none; z-index:9999; }
</style>
</head>
<body>
<div class="wrap" id="dis2026-dashboard-root">
  <div class="header">
    <div>
      <h1>♿ 2026 장애인 재난안전 실태조사 · 반자동 대시보드 (44부 + 예비 16링크)</h1>
      <div class="sub">한국장애인개발원 / 메트릭스 SNUM=666 | 면접원 #4 강영미(22부, UID 1181~1202) · #5 김정례(22부, UID 1211~1232) | ⏱️ 2분~2분30초 자동조절 · 완료 시 자동체크 (v1.5.0)</div>
    </div>
    <div class="btn-row">
      <button id="btn-copy-tm" class="btn-primary">📋 템퍼몽키 스크립트 복사</button>
      <button id="btn-dl-tm" class="btn-purple">⬇️ 템퍼몽키(.user.js) 다운로드</button>
      <button id="btn-dl-csv">⬇️ CSV 내보내기</button>
    </div>
  </div>

  <div class="stats" id="stats-bar"></div>

  <div class="toolbar">
    <button class="pill active" data-seg="ALL">전체 (44)</button>
    <button class="pill" data-seg="KANG">강영미 (22)</button>
    <button class="pill" data-seg="KIM">김정례 (22)</button>
    <button class="pill" data-seg="CENTER">센터 (4)</button>
    <button class="pill" data-seg="TODO">미완료만</button>
    <button class="pill" data-seg="G1">신체외부(16)</button>
    <button class="pill" data-seg="G2">감각(6)</button>
    <button class="pill" data-seg="G3">신체내부(8)</button>
    <button class="pill" data-seg="G4">발달(10)</button>
    <button class="pill" data-seg="G5">정신(4)</button>
    <input id="inp-q" type="text" placeholder="검색: 이름, UID, 동(상계/화정...), 장애유형..." />
  </div>

  <div class="layout">
    <div class="card">
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>완료</th><th>코드</th><th>UID</th><th>면접원</th><th>출처</th>
              <th>장애유형</th><th>정도</th><th>성명(성/나이)</th><th>거주지</th><th>실행</th>
            </tr>
          </thead>
          <tbody id="tbody"></tbody>
        </table>
      </div>
    </div>
    <div class="card">
      <div class="detail" id="detail"></div>
    </div>
  </div>

  <div class="reserve-box">
    <div style="font-weight:800;font-size:13px;">🟡 예비 링크 16개 (중도 탈락·교체 시 사용 — 링크 오픈 후 우측 하단 HUD에서 대체할 응답자 선택)</div>
    <div style="margin-top:6px;font-size:12px;color:var(--muted);">강영미 예비 (UID 1203~1210):</div>
    <div class="reserve-grid" id="res-kang"></div>
    <div style="margin-top:8px;font-size:12px;color:var(--muted);">김정례 예비 (UID 1233~1240):</div>
    <div class="reserve-grid" id="res-kim"></div>
  </div>
</div>
<div class="toast" id="toast"></div>

<script>
const RECORDS = __RECORDS_JSON__;
const BASE_URL = __BASE_URL_JSON__;
const RESERVE_KANG = [1203,1204,1205,1206,1207,1208,1209,1210];
const RESERVE_KIM = [1233,1234,1235,1236,1237,1238,1239,1240];
const TAMPERMONKEY_SCRIPT = __USERSCRIPT_JSON__;
const DONE_KEY = 'DIS2026_DONE_UIDS_V1';
const DONE_META_KEY = 'DIS2026_DONE_META_V1';

const state = { seg: 'ALL', q: '', selUid: RECORDS[0].uid };

function formatMinSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
}

function getDoneMap() {
  try { return JSON.parse(localStorage.getItem(DONE_KEY) || '{}'); } catch (_) { return {}; }
}
function getDoneMetaMap() {
  try { return JSON.parse(localStorage.getItem(DONE_META_KEY) || '{}'); } catch (_) { return {}; }
}
function saveDoneMeta(uid, meta) {
  const mm = getDoneMetaMap();
  if (meta) mm[String(uid)] = meta;
  else delete mm[String(uid)];
  try { localStorage.setItem(DONE_META_KEY, JSON.stringify(mm)); } catch (_) {}
}
function toggleDone(uid) {
  const uidStr = String(uid);
  const m = getDoneMap();
  m[uidStr] = !m[uidStr];
  try { localStorage.setItem(DONE_KEY, JSON.stringify(m)); } catch (_) {}
  const meta = m[uidStr] ? (getDoneMetaMap()[uidStr] || { completedAt: Date.now() }) : null;
  if (!m[uidStr]) saveDoneMeta(uidStr, null);
  try { window.postMessage({ type: 'DIS2026_DASH_SET_DONE', uid: uidStr, done: !!m[uidStr], meta }, '*'); } catch (_) {}
  renderStats(); renderTable(); renderDetail();
}

function markDoneExternal(uid, meta, showNotice) {
  const uidStr = String(uid);
  const m = getDoneMap();
  const wasDone = !!m[uidStr];
  m[uidStr] = true;
  try { localStorage.setItem(DONE_KEY, JSON.stringify(m)); } catch (_) {}
  if (meta && typeof meta === 'object') {
    const prev = getDoneMetaMap()[uidStr] || {};
    saveDoneMeta(uidStr, {
      elapsedSec: meta.elapsedSec != null ? meta.elapsedSec : prev.elapsedSec,
      completedAt: meta.completedAt || prev.completedAt || Date.now()
    });
  }
  renderStats(); renderTable(); renderDetail();
  if (showNotice && !wasDone) {
    const rec = RECORDS.find(r => String(r.uid) === uidStr);
    const label = rec ? `[${rec.id} · ${uidStr}] ${rec.name}` : `UID ${uidStr}`;
    const timePart = (meta && meta.elapsedSec != null) ? ` (소요 ${formatMinSec(meta.elapsedSec)})` : '';
    showToast(`🎉 ${label} 설문 완료 자동 반영!${timePart}`, '#22c55e');
  }
}

function showToast(msg, borderColor) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.borderColor = borderColor || '#38bdf8';
  t.style.display = 'block';
  clearTimeout(window.__tt);
  window.__tt = setTimeout(() => { t.style.display = 'none'; }, 3500);
}
function copyText(txt, msg) {
  navigator.clipboard.writeText(txt).then(() => showToast(msg)).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = txt; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); document.body.removeChild(ta);
    showToast(msg);
  });
}
function downloadFile(name, content, mime) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function renderStats() {
  const done = getDoneMap();
  const doneAll = RECORDS.filter(r => done[r.uid]).length;
  const doneKang = RECORDS.filter(r => r.ino === 4 && done[r.uid]).length;
  const doneKim = RECORDS.filter(r => r.ino === 5 && done[r.uid]).length;
  const doneCenter = RECORDS.filter(r => r.ddq === 1 && done[r.uid]).length;
  document.getElementById('stats-bar').innerHTML = `
    <div class="stat"><div class="label">전체 완료 현황</div><div class="val" style="color:var(--green)">${doneAll} / 44부</div></div>
    <div class="stat"><div class="label">4번 강영미 (1181~1202)</div><div class="val" style="color:var(--accent)">${doneKang} / 22부</div></div>
    <div class="stat"><div class="label">5번 김정례 (1211~1232)</div><div class="val" style="color:var(--purple)">${doneKim} / 22부</div></div>
    <div class="stat"><div class="label">센터 기관리스트</div><div class="val" style="color:var(--amber)">${doneCenter} / 4부</div></div>
    <div class="stat"><div class="label">예비 링크 대기</div><div class="val">16개</div></div>
  `;
}

function getFiltered() {
  const done = getDoneMap();
  const q = state.q.trim().toLowerCase();
  return RECORDS.filter(r => {
    if (state.seg === 'KANG' && r.ino !== 4) return false;
    if (state.seg === 'KIM' && r.ino !== 5) return false;
    if (state.seg === 'CENTER' && r.ddq !== 1) return false;
    if (state.seg === 'TODO' && done[r.uid]) return false;
    if (state.seg === 'G1' && r.a1_r !== 1) return false;
    if (state.seg === 'G2' && r.a1_r !== 2) return false;
    if (state.seg === 'G3' && r.a1_r !== 3) return false;
    if (state.seg === 'G4' && r.a1_r !== 4) return false;
    if (state.seg === 'G5' && r.a1_r !== 5) return false;
    if (q) {
      const hay = [r.id, r.uid, r.iname, r.name, r.phone, r.a1_rl, r.a1_l, r.sgg, r.emd, r.src, r.org_info, r.ddq_org].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderTable() {
  const done = getDoneMap();
  const meta = getDoneMetaMap();
  const rows = getFiltered();
  const tb = document.getElementById('tbody');
  tb.innerHTML = rows.map(r => {
    const m = meta[r.uid];
    const durBadge = (done[r.uid] && m && m.elapsedSec != null)
      ? `<div style="font-size:10px;color:var(--green);font-weight:700;margin-top:2px;">✅ ${formatMinSec(m.elapsedSec)}</div>`
      : '';
    return `
    <tr class="row ${r.uid === state.selUid ? 'sel' : ''} ${done[r.uid] ? 'done' : ''}" data-uid="${r.uid}">
      <td><input type="checkbox" class="chk-done" data-uid="${r.uid}" ${done[r.uid] ? 'checked' : ''} />${durBadge}</td>
      <td><b>${r.id}</b></td>
      <td><code>${r.uid}</code></td>
      <td>${r.iname}</td>
      <td><span class="badge ${r.ddq === 1 ? 'b-center' : 'b-self'}" title="${r.org_info || ''}">${r.ddq === 1 ? '센터 #' + r.org_no : '자체'}</span></td>
      <td>${r.a1_rl}<br/><span style="color:var(--muted);font-size:11px;">${r.a1_l}</span></td>
      <td><span class="badge ${r.a3 === 1 ? 'b-sev' : 'b-mild'}">${r.a3 === 1 ? '중증' : '경증'}</span></td>
      <td><b>${r.name}</b> (${r.sex},${r.age})<br/><span style="color:var(--muted);font-size:11px;">${r.phone || ''}</span></td>
      <td>${r.sgg.replace('고양시 ','고양 ')} ${r.emd}</td>
      <td><a class="btn btn-green" style="padding:4px 8px;font-size:11px;" href="${r.url}" target="_blank" rel="opener">🚀 열기</a></td>
    </tr>`;
  }).join('');

  tb.querySelectorAll('tr.row').forEach(tr => {
    tr.addEventListener('click', (e) => {
      if (e.target.closest('a') || e.target.classList.contains('chk-done')) return;
      state.selUid = tr.dataset.uid;
      renderTable(); renderDetail();
    });
  });
  tb.querySelectorAll('.chk-done').forEach(chk => {
    chk.addEventListener('change', (e) => {
      e.stopPropagation();
      toggleDone(chk.dataset.uid);
    });
  });
}

function renderDetail() {
  const r = RECORDS.find(x => x.uid === state.selUid) || RECORDS[0];
  const done = !!getDoneMap()[r.uid];
  const meta = getDoneMetaMap()[r.uid];
  const doneChip = done
    ? `<span class="badge b-center" style="margin-left:4px;">✅ 완료${(meta && meta.elapsedSec != null) ? ' · ' + formatMinSec(meta.elapsedSec) : ''}</span>`
    : '';
  const box = document.getElementById('detail');
  box.innerHTML = `
    <h2>
      <span>[${r.id}] ${r.name} (${r.sex}, 만${r.age}세)${doneChip}</span>
      <span class="badge ${r.ddq === 1 ? 'b-center' : 'b-self'}">${r.ddq === 1 ? '센터 · ' + r.ddq_org : r.src}</span>
    </h2>
    <div class="btn-row" style="margin-bottom:8px;">
      <a class="btn btn-green" href="${r.url}" target="_blank" rel="opener">🚀 1:1 설문 열기 (UID=${r.uid})</a>
      <button id="btn-toggle-done">${done ? '↩️ 미완료로 변경' : '✅ 완료 체크'}</button>
      <button id="btn-copy-one">📋 요약 복사</button>
    </div>

    <div class="sec">
      <div class="sec-t">기본·일반현황 (QQ1 ~ QQ23)</div>
      <div class="kv">
        <div class="k">면접원 / UID</div><div>${r.ino}번 ${r.iname} (${r.iphone}) / UID=${r.uid}</div>
        <div class="k">출생 / 거주지</div><div>${r.by}년 ${r.bm}월 / ${r.sido} ${r.sgg} ${r.emd} (키:${r.qq1k})</div>
        <div class="k">주거 / 승강기</div><div>주택코드 ${r.qq6} · 층수 ${r.qq7} · 승강기 ${r.qq8 === 1 ? '있음' : '없음'}</div>
        <div class="k">수급 / 활동지원</div><div>수급코드 ${r.qq11} · 활동지원 ${r.qq12 === 2 ? '<b>이용(월 ' + r.qq13 + '시간)</b>' : '미이용'} · 월소득 ${r.qq14}만원</div>
        <div class="k">대리응답</div><div>${r.proxy.qq15 === 1 ? '<b style="color:var(--amber)">예 (당사자 현장동의 · ' + ({1:'배우자',2:'부모',3:'자녀',4:'형제자매',5:'친척',6:'활동지원사',7:'기타'}[r.proxy.qq18] || '부모') + ')</b>' : '아니오 (본인응답)'}</div>
        <div class="k">가구원(SQ/SQQ)</div><div>${r.sq.sq === 1 ? '1인가구' : '다인가구(' + r.sq.cnt + '명): ' + r.summary_sqq}</div>
      </div>
    </div>

    <div class="sec">
      <div class="sec-t">장애특성 (A1 ~ A11)</div>
      <div class="kv">
        <div class="k">장애유형/정도</div><div><b>${r.a1_rl}</b> · ${r.a1_l} · <b>${r.a3_l}</b></div>
        <div class="k">발생 / 중복</div><div>${r.a2 === 1 ? '선천적' : '후천적'} / 중복장애 ${r.a4 === 1 ? '있음' : '없음'}</div>
        <div class="k">보조기기 / 소통</div><div>보조기기 ${r.a5 === 1 ? '사용(' + r.a5_1.join(',') + ')' : '미사용'} / 의사소통 코드 ${r.a6}</div>
        <div class="k">건강 / 질환</div><div>건강 ${r.a7}점 / 만성질환 ${r.a8.join(',')} / 약물 ${r.a8_1.join(',')}</div>
      </div>
    </div>

    <div class="sec">
      <div class="sec-t">재난취약·예방·교육·대비·복구·욕구 (B ~ G)</div>
      <div class="kv">
        <div class="k">취약성(B1/B2)</div><div>${r.summary_b1} (최대우려 코드 ${r.b2})</div>
        <div class="k">교육/대비(D/E)</div><div>${r.summary_d1} / 119안심콜 ${r.e7_1 === 1 ? '등록' : '미등록'} / 비상연락: ${r.summary_e9}</div>
        <div class="k">10년 피해(F1)</div><div>${r.f1 === 1 ? '없음 (G1 직행)' : (r.f1 - 1) + '회 (최대피해 코드 ' + r.f2_1_1 + ')'}</div>
        <div class="k">우선정책(G1)</div><div>1순위: ${r.g1[0]}번 / 2순위: ${r.g1[1]}번</div>
        <div class="k">주관식(G19)</div><div>${r.g19 || '<span style="color:var(--muted)">(없음 · 공란 통과)</span>'}</div>
      </div>
    </div>

    <div class="sec">
      <div class="sec-t">완료 직전 현장 확인 항목 (DQ2 · DDQ)</div>
      <div class="kv">
        <div class="k">답례품(DQ2)</div><div style="color:var(--green);font-weight:700;">성명(${r.name}) · 휴대폰(${r.phone}) 자동입력 완료</div>
        <div class="k">출처(DDQ)</div><div style="color:var(--green);font-weight:700;">${r.ddq === 1 ? '1:기관리스트 → [' + r.ddq_org + '] 자동입력 후 확인·제출' : '2:자체리스트 (확인 후 직접 최종 제출)'}</div>
      </div>
    </div>
  `;

  box.querySelector('#btn-toggle-done').addEventListener('click', () => toggleDone(r.uid));
  box.querySelector('#btn-copy-one').addEventListener('click', () => {
    const txt = `[${r.id}] ${r.name}(${r.sex}, ${r.by}년/만${r.age}세) | ${r.phone} | UID=${r.uid} | ${r.iname}\n${r.a1_rl} / ${r.a1_l} / ${r.a3_l} | ${r.ddq === 1 ? r.org_info : r.src}\n거주지: ${r.sido} ${r.sgg} ${r.emd}\n링크: ${r.url}\nG19: ${r.g19 || '(없음)'}`;
    copyText(txt, `[${r.id}] ${r.name} 요약 복사 완료`);
  });
}

function renderReserves() {
  document.getElementById('res-kang').innerHTML = RESERVE_KANG.map((u, i) =>
    `<a class="btn" href="${BASE_URL}${u}" target="_blank" rel="opener">강 예비${i+1} (UID=${u})</a>`
  ).join('');
  document.getElementById('res-kim').innerHTML = RESERVE_KIM.map((u, i) =>
    `<a class="btn" href="${BASE_URL}${u}" target="_blank" rel="opener">김 예비${i+1} (UID=${u})</a>`
  ).join('');
}

// 설문 탭(postMessage) 및 Tampermonkey GM 브릿지(DIS2026_SYNC_MAP) 실시간 완료 수신
window.addEventListener('message', (ev) => {
  const d = ev && ev.data;
  if (!d || typeof d !== 'object') return;
  if (d.type === 'DIS2026_SURVEY_DONE' && d.uid) {
    markDoneExternal(String(d.uid), { elapsedSec: d.elapsedSec, completedAt: d.completedAt }, true);
  } else if (d.type === 'DIS2026_SYNC_MAP' && d.map && typeof d.map === 'object') {
    const prevDone = getDoneMap();
    const nextDone = Object.assign({}, prevDone);
    const nextMeta = getDoneMetaMap();
    const newlyDone = [];
    Object.keys(d.map).forEach((uidStr) => {
      const entry = d.map[uidStr];
      if (!entry) return;
      if (!prevDone[uidStr]) newlyDone.push(uidStr);
      nextDone[uidStr] = true;
      nextMeta[uidStr] = Object.assign({}, nextMeta[uidStr] || {}, entry);
    });
    if (newlyDone.length) {
      try { localStorage.setItem(DONE_KEY, JSON.stringify(nextDone)); } catch (_) {}
      try { localStorage.setItem(DONE_META_KEY, JSON.stringify(nextMeta)); } catch (_) {}
      renderStats(); renderTable(); renderDetail();
      const firstUid = newlyDone[0];
      const rec = RECORDS.find(r => String(r.uid) === firstUid);
      const label = rec ? `[${rec.id} · ${firstUid}] ${rec.name}` : `UID ${firstUid}`;
      const extra = newlyDone.length > 1 ? ` 외 ${newlyDone.length - 1}건` : '';
      showToast(`🎉 ${label}${extra} 설문 완료 동기화 완료!`, '#22c55e');
    }
  }
});

document.querySelectorAll('.pill').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.pill').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.seg = btn.dataset.seg;
    renderTable();
  });
});
document.getElementById('inp-q').addEventListener('input', (e) => { state.q = e.target.value; renderTable(); });
document.getElementById('btn-copy-tm').addEventListener('click', () => {
  copyText(TAMPERMONKEY_SCRIPT, '✅ 템퍼몽키 스크립트(v1.5.1) 복사 완료! Tampermonkey 새 스크립트에 붙여넣으세요.');
});
document.getElementById('btn-dl-tm').addEventListener('click', () => {
  downloadFile('2026_장애인재난안전_반자동_템퍼몽키.user.js', TAMPERMONKEY_SCRIPT, 'text/javascript;charset=utf-8');
  showToast('⬇️ 2026_장애인재난안전_반자동_템퍼몽키.user.js 다운로드');
});
document.getElementById('btn-dl-csv').addEventListener('click', () => {
  const done = getDoneMap();
  const cols = ['id','uid','iname','src','org_info','a1_rl','a1_l','a3_l','name','phone','sex','by','age','sgg','emd','url','g19'];
  const esc = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const csv = '\uFEFF' + ['done', ...cols].join(',') + '\n' + RECORDS.map(r => [done[r.uid] ? '완료' : '미완료', ...cols.map(c => r[c])].map(esc).join(',')).join('\n');
  downloadFile('2026_장애인재난안전_44명_진행현황.csv', csv, 'text/csv;charset=utf-8');
  showToast('⬇️ CSV 파일 다운로드');
});

renderStats();
renderTable();
renderDetail();
renderReserves();
</script>
</body>
</html>
"""


def main():
    data = json.loads(QUOTA_ALL_PATH.read_text(encoding="utf-8"))
    records = build_compact_records(data)
    assert len(records) == 44, f"Expected 44 records, got {len(records)}"

    records_json = json.dumps(records, ensure_ascii=False, separators=(",", ":"))
    userjs = USERSCRIPT_TEMPLATE.replace("__RECORDS_JSON__", records_json)

    # Escape </script> inside JSON-encoded userscript for safe embedding in HTML
    userjs_json_for_html = json.dumps(userjs, ensure_ascii=False).replace("</script>", "<\\/script>")
    dash_html = (
        DASHBOARD_TEMPLATE
        .replace("__RECORDS_JSON__", records_json)
        .replace("__BASE_URL_JSON__", json.dumps(BASE_URL))
        .replace("__USERSCRIPT_JSON__", userjs_json_for_html)
    )

    server_payload = {
        "version": "1.5.1",
        "surveyTitle": "2026년 장애인 재난안전 실태조사 (강영미·김정례 44부 · 반자동)",
        "snum": 666,
        "baseUrl": BASE_URL,
        "googleSheetUrl": GOOGLE_SHEET_URL,
        "reserveKang": [1203, 1204, 1205, 1206, 1207, 1208, 1209, 1210],
        "reserveKim": [1233, 1234, 1235, 1236, 1237, 1238, 1239, 1240],
        "records": records,
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    OUT_RECORDS_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_USERJS.write_text(userjs, encoding="utf-8")
    OUT_DASH.write_text(dash_html, encoding="utf-8")
    OUT_RECORDS_JSON.write_text(json.dumps(server_payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[OK] 템퍼몽키 생성 완료: {OUT_USERJS} ({len(userjs):,} bytes)")
    print(f"[OK] 대시보드 생성 완료: {OUT_DASH} ({len(dash_html):,} bytes)")
    print(f"[OK] 서버 설정 JSON 생성 완료: {OUT_RECORDS_JSON} ({OUT_RECORDS_JSON.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
