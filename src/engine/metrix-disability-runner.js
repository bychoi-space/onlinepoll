/**
 * [2026년 장애인 재난안전 실태조사 (메트릭스 SNUM=666 · 한국장애인개발원)]
 * AutoSurvey AI Playwright 전용 헤드리스 자동화 러너
 *
 * 핵심 원칙:
 * 1. 강영미 22부(UID 1181~1202) + 김정례 22부(UID 1211~1232) = 44부 정밀 프로필(src/config/disability-semi-auto-records.json) 1:1 매칭.
 * 2. 전 237노드(QQ1~QQ23, SQ/SQQ, A1~A11_1, B1~B9, C1~C6_1, D1~D2_1, E1~E12_6, F1~F3, G1~G19, DQ1/DQ2, DDQ) 완벽 대응.
 * 3. 현실화 보정 및 현장 요구사항 100% 반영:
 *    - 센터 4부(노원구 3개 기관: 24 서울시립북부장애인종합복지관 2부, 25 서울시립상이군경복지관 1부, 1226 노원중증장애인독립생활센터 1부)
 *    - 대리응답 14부(발달10+정신4 / 부모11·배우자2·활동지원사1), 신체외부 중증은 본인응답
 *    - 활동지원 이용시간(QQ13: 월 90~180h), 44명 실측 전화번호(DQ2), C3 비해당 혼합, E3/E4 모른다 위주, D2/E1 기타 공란, G19 단문 22명/공란 22명
 * 4. 인간형 페이싱(기본 2분15초~2분55초, STEP 2에서 자유 조절 가능) + 완료 직전(DDQ) 안전 대기 기본 활성화(stopBeforeComplete=true).
 */
import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';
import { ROOT_DIR } from '../config/env.js';
import { resolveChromiumLaunchOptions } from '../utils/chromium-launcher.js';

export const METRIX_DISABILITY_BASE_URL = 'https://survey.metrix.co.kr/?ACCESS_KEY=9bd8c5d7fb6341259b9f&grpid=&UID=';
const RECORDS_CONFIG_PATH = path.join(ROOT_DIR, 'src', 'config', 'disability-semi-auto-records.json');

let cachedRecordsByUid = null;

function loadRecordsMap() {
  if (cachedRecordsByUid) return cachedRecordsByUid;
  const map = new Map();
  if (fs.existsSync(RECORDS_CONFIG_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(RECORDS_CONFIG_PATH, 'utf-8'));
      for (const r of parsed.records || []) {
        if (r && r.uid != null) map.set(String(r.uid).trim(), r);
      }
    } catch (err) {
      console.error('[MetrixDisabilityRunner] 설정 JSON 파싱 오류:', err.message);
    }
  }
  cachedRecordsByUid = map;
  return map;
}

export function loadDisabilityCompactRecordByUid(uid) {
  const map = loadRecordsMap();
  return map.get(String(uid || '').trim()) || null;
}

function hashSeed(str = '') {
  let h = 0;
  const s = String(str || '1');
  for (let i = 0; i < s.length; i++) {
    h = ((h * 31) + s.charCodeAt(i)) >>> 0;
  }
  return h;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function formatMinSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}분 ${r < 10 ? '0' : ''}${r}초`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 브라우저 페이지 컨텍스트 내부에서 현재 보이는 SNUM=666 문항을 1페이지 단위 자동 채우기
 * (Playwright 단일 객체 인자 원칙 엄수)
 */
async function fillCurrentMetrixDisabilityPage(page, rec) {
  return await page.evaluate(async ({ rec }) => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    function isVisible(el) {
      if (!el) return false;
      const style = window.getComputedStyle(el);
      if (!style || style.display === 'none' || style.visibility === 'hidden') return false;
      if (el.offsetParent === null && style.position !== 'fixed') return false;
      return true;
    }

    function triggerChange(el) {
      if (!el) return;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      if (window.jQuery) {
        try {
          window.jQuery(el).trigger('input').trigger('change').trigger('keyup');
        } catch (err) {
          console.warn('[MetrixDisability] jQuery trigger warn:', err?.message);
        }
      }
    }

    function setInputVal(el, val) {
      if (!el) return false;
      el.focus();
      el.value = String(val);
      triggerChange(el);
      el.blur();
      return true;
    }

    function clickRadio(el) {
      if (!el || el.disabled) return false;
      if (!el.checked) el.click();
      el.checked = true;
      if (window.jQuery) {
        try {
          window.jQuery(el).prop('checked', true).trigger('change');
        } catch (err) {
          console.warn('[MetrixDisability] clickRadio jQuery warn:', err?.message);
        }
      } else {
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return true;
    }

    function setCheckbox(el, wantChecked) {
      if (!el || el.disabled) return false;
      if (Boolean(el.checked) !== Boolean(wantChecked)) {
        el.click();
      }
      el.checked = Boolean(wantChecked);
      if (window.jQuery) {
        try {
          window.jQuery(el).prop('checked', Boolean(wantChecked)).trigger('change');
        } catch (err) {
          console.warn('[MetrixDisability] setCheckbox jQuery warn:', err?.message);
        }
      } else {
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return true;
    }

    function getVisibleQuestionNames() {
      const nodes = document.querySelectorAll('[question-name]');
      const out = [];
      nodes.forEach((el) => {
        const qn = el.getAttribute('question-name');
        if (qn && isVisible(el) && out.indexOf(qn) === -1) out.push(qn);
      });
      return out;
    }

    function pickRadio(qname, val) {
      const sel = `input[type="radio"][qname="${qname}"][akey="${val}"], input[type="radio"][qname="${qname}"][aKey="${val}"], input[type="radio"][qname="${qname}"][value="${val}"], #${qname}_${val}`;
      let el = document.querySelector(sel);
      if (!el) {
        const wrapper = document.querySelector(`[question-name="${qname}"]`);
        if (wrapper) {
          el = wrapper.querySelector(`input[type="radio"][akey="${val}"], input[type="radio"][aKey="${val}"], input[type="radio"][value="${val}"]`);
        }
      }
      return clickRadio(el);
    }

    function pickChecks(qname, vals) {
      const wrapper = document.querySelector(`[question-name="${qname}"]`);
      if (!wrapper) return false;
      const wantSet = {};
      (vals || []).forEach((v) => { wantSet[String(v)] = true; });
      const inputs = wrapper.querySelectorAll('input[type="checkbox"]');
      inputs.forEach((inp) => {
        const k = inp.getAttribute('akey') || inp.getAttribute('aKey') || inp.value;
        const want = Boolean(wantSet[String(k)]);
        if (inp.checked && !want) setCheckbox(inp, false);
      });
      inputs.forEach((inp) => {
        const k = inp.getAttribute('akey') || inp.getAttribute('aKey') || inp.value;
        if (wantSet[String(k)]) setCheckbox(inp, true);
      });
      return true;
    }

    function pickRadiosetCell(qname, vKey, hKey) {
      let el =
        document.querySelector(`input[type="radio"][qname="${qname}"][vkey="${vKey}"][hkey="${hKey}"]`) ||
        document.querySelector(`input[type="radio"][qname="${qname}"][vKey="${vKey}"][hKey="${hKey}"]`) ||
        document.getElementById(`${qname}_${vKey}_${hKey}`);
      if (!el) {
        const wrapper = document.querySelector(`[question-name="${qname}"]`);
        if (wrapper) {
          el = wrapper.querySelector(`tr[vKey="${vKey}"] input[type="radio"][value="${hKey}"], tr[vkey="${vKey}"] input[type="radio"][value="${hKey}"]`);
        }
      }
      if (!el || el.disabled) return false;
      const lbl = el.closest('label');
      if (lbl && !isVisible(lbl)) return false;
      return clickRadio(el);
    }

    function pickComplexCell(qname, colName, vKey, hKey) {
      let el =
        document.querySelector(`input[type="radio"][qname="${qname}"][colname="${colName}"][vkey="${vKey}"][hkey="${hKey}"]`) ||
        document.querySelector(`input[type="radio"][qname="${qname}"][colName="${colName}"][vKey="${vKey}"][hKey="${hKey}"]`) ||
        document.getElementById(`${qname}_${colName}_${vKey}_${hKey}`);
      if (!el) {
        const wrapper = document.querySelector(`[question-name="${qname}"]`);
        if (wrapper) {
          const tr = wrapper.querySelector(`tr[vKey="${vKey}"], tr[vkey="${vKey}"]`);
          if (tr && !tr.classList.contains('disabled')) {
            el =
              tr.querySelector(`input[type="radio"][colname="${colName}"][hkey="${hKey}"]`) ||
              tr.querySelector(`input[type="radio"][colname="${colName}"][value="${hKey}"]`) ||
              tr.querySelector(`td[col-name="${colName}"] input[type="radio"][value="${hKey}"]`) ||
              tr.querySelector(`input[type="radio"][name="${colName}_${vKey}"][value="${hKey}"]`);
          }
        }
      }
      if (!el || el.disabled) return false;
      const lbl = el.closest('label');
      if (lbl && !isVisible(lbl)) return false;
      return clickRadio(el);
    }

    function clampNum(v, lo, hi) {
      return Math.max(lo, Math.min(hi, Math.round(v)));
    }

    function detOffset(seedStr, mod) {
      let h = 0;
      for (let i = 0; i < seedStr.length; i++) {
        h = ((h * 31) + seedStr.charCodeAt(i)) >>> 0;
      }
      return h % mod;
    }

    function getProgressRatio(qids) {
      try {
        if (window.Questions && typeof window.Questions.progress === 'number' && window.Questions.progress > 0) {
          return Math.max(0.01, Math.min(0.995, window.Questions.progress / 100));
        }
      } catch (err) {
        console.warn('[MetrixDisability] progress read warn:', err?.message);
      }
      const q = (qids && qids[0]) || '';
      if (!q || q === 'TITLE' || q === 'DESC') return 0.01;
      if (/^QQ/.test(q)) return 0.05;
      if (/^SQ/.test(q)) return 0.09;
      if (/^A[1-5]/.test(q)) return 0.18;
      if (/^A/.test(q)) return 0.28;
      if (/^B/.test(q)) return 0.42;
      if (/^C/.test(q)) return 0.56;
      if (/^D/.test(q)) return 0.68;
      if (/^E/.test(q)) return 0.80;
      if (/^F/.test(q)) return 0.88;
      if (/^G/.test(q)) return 0.95;
      if (/^DQ/.test(q)) return 0.985;
      if (q === 'DDQ') return 0.995;
      return 0.5;
    }

    function isCompleteScreen(visibleQs) {
      if (visibleQs.some((q) => /^(OUT|TXT_OUT|OVER|TXT_OVER|BAD|TXT_BAD)/i.test(q))) return false;
      if (visibleQs.some((q) => /^(COMPLETE|TXT_COMPLETE)/i.test(q))) return true;
      const txt = (document.body && document.body.innerText) ? document.body.innerText : '';
      return txt.includes('조사에 참여해 주셔서 대단히 감사합니다') || txt.includes('설문이 완료되었습니다');
    }

    async function fillQQ1Depth() {
      const s1 = document.querySelector('select[qname="QQ1"][data-depth="1"]');
      if (!s1) return false;
      function pickOptionByTextOrVal(sel, targetText, targetVal) {
        const opts = Array.from(sel.options || []);
        let match = opts.find((o) => (targetVal && (o.value === String(targetVal) || o.getAttribute('data-id') === String(targetVal))) || (o.textContent || '').trim() === targetText);
        if (!match) match = opts.find((o) => (o.textContent || '').indexOf(targetText) !== -1);
        if (!match) return false;
        sel.value = match.value;
        triggerChange(sel);
        return true;
      }
      async function waitForDepth(depth) {
        for (let t = 0; t < 45; t++) {
          const el = document.querySelector(`select[qname="QQ1"][data-depth="${depth}"]`);
          if (el && el.options && el.options.length > 1) return el;
          await sleep(100);
        }
        return document.querySelector(`select[qname="QQ1"][data-depth="${depth}"]`);
      }
      for (let t0 = 0; t0 < 35; t0++) {
        if (s1.options && s1.options.length > 1) break;
        await sleep(100);
      }
      if (!pickOptionByTextOrVal(s1, rec.sido, null)) return false;
      const s2 = await waitForDepth(2);
      if (!s2 || !pickOptionByTextOrVal(s2, rec.sgg, null)) return false;
      const s3 = await waitForDepth(3);
      if (!s3 || !pickOptionByTextOrVal(s3, rec.emd, rec.qq1k)) return false;
      return true;
    }

    async function fillSQQ() {
      const wrapper = document.querySelector('[question-name="SQQ"]');
      if (!wrapper) return false;
      const members = (rec.sq && rec.sq.members) || [];
      if (!members.length) return false;

      for (let tries = 0; tries < 10; tries++) {
        const curRows = wrapper.querySelectorAll('table[qname="SQQ"] tbody tr.row');
        if (curRows.length >= members.length) break;
        if (window.Modules && window.Modules.MANYROW && window.jQuery) {
          window.Modules.MANYROW.addRow(window.jQuery(wrapper));
        } else {
          const addBtn = wrapper.querySelector('button');
          if (addBtn) addBtn.click();
        }
        await sleep(150);
      }

      const rows = wrapper.querySelectorAll('table[qname="SQQ"] tbody tr.row');
      for (let i = 0; i < members.length && i < rows.length; i++) {
        const m = members[i];
        const tr = rows[i];
        const setManyRadio = (col, key, label) => {
          const td = tr.querySelector(`td[col-name="${col}"]`);
          if (!td) return;
          const rk = td.querySelector('input.radio-k');
          const rv = td.querySelector('input.radio-v');
          if (rk) {
            rk.removeAttribute('disabled');
            rk.value = String(key);
            triggerChange(rk);
          }
          if (rv) {
            rv.value = String(label);
            triggerChange(rv);
          }
        };
        setManyRadio('SQQ1', m.rel_k, m.rel_v);
        setManyRadio('SQQ2', m.sex_k, m.sex_v);
        const td3 = tr.querySelector('td[col-name="SQQ3"]');
        if (td3) {
          const selY = td3.querySelector('select#birth-year, select');
          const inpY = td3.querySelector('input[data-column="SQQ3_NUMBER_1"], input.manyrow');
          if (selY) {
            if (selY.options.length <= 1) {
              for (let y = 2026; y >= 1900; y--) selY.add(new Option(String(y), String(y)));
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
        if (window.Modules && window.Modules.MANYROW && window.jQuery) {
          try {
            window.Modules.MANYROW.visibleProcess(window.jQuery(wrapper));
          } catch (err) {
            console.warn('[MetrixDisability] MANYROW visibleProcess warn:', err?.message);
          }
        }
        await sleep(80);
        if (m.dis_yn_k === 1) {
          setManyRadio('SQQ6', m.dis_k, m.dis_v);
          setManyRadio('SQQ7', m.deg_k, m.deg_v);
        }
      }
      return true;
    }

    function getB1Difficulties() {
      if (rec.a1_r === 1) return rec.a3 === 1 ? [1, 5] : [1];
      if (rec.a1_r === 2) {
        if (rec.a1 === 3) return [2, 1];
        if (rec.a1 === 4) return [3, 4];
        return [4, 6];
      }
      if (rec.a1_r === 3) return [7, 5];
      if (rec.a1_r === 4) return [6, 5, 4];
      return [5, 7];
    }

    function fillBMatrix(qname) {
      const isSevere = rec.a3 === 1;
      let base = 2;
      if (qname === 'B3') base = (rec.a1_r === 1 || rec.a1_r === 3) ? (isSevere ? 3.6 : 2.6) : (isSevere ? 3.1 : 2.3);
      else if (qname === 'B4') base = (rec.a1_r === 5) ? 3.8 : (rec.a1_r === 4 ? 3.5 : (isSevere ? 3.2 : 2.5));
      else if (qname === 'B5') base = (rec.qq11 <= 2) ? 3.5 : 2.5;
      else if (qname === 'B6') base = (rec.sq.sq === 1) ? 3.4 : 2.3;
      else if (qname === 'B7') base = (rec.a1_r === 2 || rec.a1_r === 4) ? 3.4 : (rec.a4 === 1 ? 3.3 : 1.7);
      else if (qname === 'B8') base = (rec.qq6 === 2) ? 2.2 : 2.8;
      else if (qname === 'B9') base = 2.4;
      for (let v = 1; v <= 13; v++) {
        let bump = 0;
        if (qname === 'B3' && rec.a1_r === 1 && (v === 1 || v === 10 || v === 12)) bump = 0.5;
        if (qname === 'B3' && rec.a1_r === 3 && (v === 3 || v === 4 || v === 5)) bump = 0.5;
        if (qname === 'B7' && rec.a1_r === 2 && (v === 8 || v === 10 || v === 13)) bump = 0.5;
        const jitter = (detOffset(rec.uid + qname + v, 3) - 1) * 0.45;
        pickRadiosetCell(qname, v, clampNum(base + bump + jitter, 1, 4));
      }
      return true;
    }

    async function fillC1AndC1_1() {
      const isApt = rec.qq6 === 2;
      const isSoloDev = (rec.a1_r === 4 && rec.sq.sq === 1);
      for (let v = 1; v <= 19; v++) {
        let know = 1;
        let has = 2;
        if ([1, 3, 7, 9, 10, 12, 16, 17, 18].includes(v)) has = 1;
        else if ([2, 5, 11, 13, 14].includes(v)) has = isApt ? 1 : 2;
        else if (v === 4 || v === 15) { know = 2; has = 2; }
        else if (v === 6) has = isApt ? 1 : 2;
        else if (v === 8) { know = 1; has = (rec.c4 === 1 && rec.sq.sq === 1) ? 1 : 2; }
        else if (v === 19) { know = 1; has = (detOffset(rec.uid + 'c19', 2) === 0) ? 1 : 2; }

        pickComplexCell('C1', 'C1_1', v, know);
        if (know === 1) {
          pickComplexCell('C1', 'C1_2', v, has);
          if (has === 1) pickComplexCell('C1', 'C1_3', v, isSoloDev && v >= 11 ? 2 : 1);
          const knowHow = (v >= 16 || v === 7 || v === 9 || v === 10) ? 1 : (isSoloDev ? 2 : 1);
          pickComplexCell('C1', 'C1_4', v, knowHow);
        }
      }
      if (document.querySelector('[question-name="C1_1"]')) {
        const applicable = (rec.qq7 === 3 || rec.qq7 === 4) ? 1 : 2;
        pickComplexCell('C1_1', 'C1_1A', 1, 1);
        await sleep(60);
        pickComplexCell('C1_1', 'C1_1B', 1, applicable);
        await sleep(60);
        if (applicable === 1) {
          pickComplexCell('C1_1', 'C1_1C', 1, isApt ? 1 : 2);
          await sleep(60);
          if (isApt) pickComplexCell('C1_1', 'C1_1D', 1, 1);
        }
        pickComplexCell('C1_1', 'C1_1E', 1, 2);
      }
      return true;
    }

    function fillC3() {
      const isApt = rec.qq6 === 2;
      const isSevere = rec.a3 === 1;
      const base = (rec.sq.sq === 1 && rec.a1_r >= 4) ? 2 : (isSevere ? 3 : 4);
      for (let v = 1; v <= 6; v++) {
        let applicable = 1;
        if (v === 1 && detOffset(rec.uid + 'c3_gas', 4) === 0) applicable = 2;
        else if (v === 4 && (!isApt || detOffset(rec.uid + 'c3_ext', 2) === 0)) applicable = 2;
        else if (v === 5 && (!isApt || detOffset(rec.uid + 'c3_ver', 3) === 0)) applicable = 2;
        else if (v === 6 && (!isApt || isSevere || detOffset(rec.uid + 'c3_esc', 2) === 0)) applicable = 2;
        pickComplexCell('C3', 'C3_1', v, applicable);
        if (applicable === 1) {
          const prac = (v <= 3)
            ? clampNum(base + detOffset(rec.uid + 'c3' + v, 2), 3, 5)
            : clampNum(base - 1 + detOffset(rec.uid + 'c3' + v, 2), 2, 4);
          pickComplexCell('C3', 'C3_2', v, prac);
        }
      }
      return true;
    }

    function fillD1() {
      for (let v = 1; v <= 5; v++) {
        if (rec.d1_none) {
          pickRadiosetCell('D1', v, 1);
        } else {
          const picked = (rec.qq21 === 1) ? (v === 3 || v === 4) : (v === 1);
          pickRadiosetCell('D1', v, picked ? (2 + detOffset(rec.uid + 'd1' + v, 2)) : 1);
        }
      }
      return true;
    }

    function fillD2() {
      const wrapper = document.querySelector('[question-name="D2"]');
      if (!wrapper) return false;
      const trs = wrapper.querySelectorAll('tr[vKey]:not(.disabled), tr[vkey]:not(.disabled)');
      trs.forEach((tr) => {
        const vk = Number(tr.getAttribute('vKey') || tr.getAttribute('vkey') || 0);
        if (!vk || vk === 7) return; // 7번 기타 공란 유지
        const hasExp = (rec.d2_has_exp && vk === 5) ? 1 : 2;
        const need = (vk === 5 || vk === 1 || (rec.a1_r === 1 && vk === 6) || (rec.a1_r === 3 && vk === 2)) ? 4 : 3;
        const elA = document.getElementById(`D2_A_${vk}_${hasExp}`) || tr.querySelector(`input[headname="A"][value="${hasExp}"]`);
        const elB = document.getElementById(`D2_B_${vk}_${need}`) || tr.querySelector(`input[headname="B"][value="${need}"]`);
        if (elA) clickRadio(elA);
        if (elB) clickRadio(elB);
      });
      return true;
    }

    function fillE1() {
      const wrapper = document.querySelector('[question-name="E1"]');
      if (!wrapper) return false;
      const isSevere = rec.a3 === 1;
      const trs = wrapper.querySelectorAll('tr[vKey]:not(.disabled), tr[vkey]:not(.disabled)');
      trs.forEach((tr) => {
        const vk = Number(tr.getAttribute('vKey') || tr.getAttribute('vkey') || 0);
        if (!vk || vk === 13) return; // 13번 기타 공란 유지
        let know;
        if (rec.a1_r === 4 || rec.a1_r === 5) know = (detOffset(rec.uid + 'e1k' + vk, 3) === 0) ? 2 : 1;
        else if (!isSevere && (vk === 3 || vk === 5 || vk === 10) && detOffset(rec.uid + 'e1m' + vk, 2) === 0) know = 3;
        else if (isSevere && vk === 5 && !rec.d1_none) know = 3;
        else know = 1 + detOffset(rec.uid + 'e1k' + vk, 2);
        pickComplexCell('E1', 'E1_1', vk, know);
        if (know >= 3) {
          const canDo = isSevere ? (rec.a1_r === 1 ? 1 : 2) : 3;
          pickComplexCell('E1', 'E1_2', vk, canDo);
        }
      });
      return true;
    }

    function fillE6() {
      for (let v = 1; v <= 17; v++) {
        let know = 2;
        let used = 2;
        if (v === 1) {
          if (rec.qq12 === 2) { know = 1; used = 1; }
          else if (detOffset(rec.uid + 'e6_1', 3) === 0) { know = 1; used = 2; }
        } else if (v === 3) {
          if (rec.qq11 <= 2 && detOffset(rec.uid + 'e6_3', 2) === 0) {
            know = 1;
            used = (rec.qq11 === 1 && detOffset(rec.uid + 'e6_3u', 2) === 0) ? 1 : 2;
          }
        } else if (v === 11) {
          if (detOffset(rec.uid + 'e6_11', 3) === 0) { know = 1; used = 2; }
        } else if (v === 14) {
          if (rec.c4 === 1) { know = 1; used = 1; }
        } else if (v === 12) {
          if (rec.qq21 === 1 && rec.age <= 45 && detOffset(rec.uid + 'e6_12', 2) === 0) { know = 1; used = 2; }
        } else if (v === 7) {
          if (rec.sq.sq === 1 && rec.qq11 === 1 && detOffset(rec.uid + 'e6_7', 2) === 0) { know = 1; used = 1; }
        }
        pickComplexCell('E6', 'E6_1', v, know);
        if (know === 1) pickComplexCell('E6', 'E6_2', v, used);
      }
      return true;
    }

    async function fillF2Matrix(qname) {
      const workingOrSchool = (rec.qq21 >= 1 && rec.qq21 <= 6) ? 1 : 2;
      pickRadiosetCell(qname, 4, workingOrSchool);
      await sleep(120);
      const positiveRows = { 1: 1, 2: 1, 3: 1, 20: 1, 25: 1, 31: 1, 32: 1, 33: 1 };
      if (rec.a1_r === 3 || rec.a1_r === 1) { positiveRows[15] = 1; positiveRows[18] = 1; positiveRows[19] = 1; }
      if (rec.qq12 === 2) { positiveRows[16] = 1; positiveRows[22] = 1; }
      if (workingOrSchool === 1) { positiveRows[5] = 1; positiveRows[6] = 1; positiveRows[8] = 1; }
      for (let v = 1; v <= 33; v++) {
        if (v === 4) continue;
        if (workingOrSchool === 2 && (v === 5 || v === 6 || v === 7)) continue;
        pickRadiosetCell(qname, v, positiveRows[v] ? 1 : 2);
      }
      return true;
    }

    function fillGMatrix(qname) {
      for (let v = 1; v <= 10; v++) {
        let high = (v === 1 || v === 4 || v === 5 || v === 8);
        if (rec.a1_r === 2 && v === 10) high = true;
        pickRadiosetCell(qname, v, high ? 4 : (3 + detOffset(rec.uid + qname + v, 2)));
      }
      return true;
    }

    async function fillG1Grade() {
      const wrapper = document.querySelector('[question-name="G1"]');
      if (!wrapper) return false;
      const reBtn = wrapper.querySelector('button.re-select');
      if (reBtn && wrapper.querySelectorAll('div.s-gradeclick.selected').length > 0) {
        reBtn.click();
        await sleep(80);
      }
      const picks = rec.g1 || [2, 4];
      for (let i = 0; i < 2; i++) {
        const card = wrapper.querySelector(`div.s-gradeclick[qname="G1"][akey="${picks[i]}"], div.s-gradeclick[qname="G1"][aKey="${picks[i]}"]`);
        if (card && !card.classList.contains('selected')) {
          card.click();
          await sleep(80);
        }
      }
      return true;
    }

    const visibleQs = getVisibleQuestionNames();
    const progress = getProgressRatio(visibleQs);

    if (isCompleteScreen(visibleQs)) {
      return { status: 'COMPLETED', qids: visibleQs, progress: 1.0, message: '설문 완료 화면(COMPLETE) 도달' };
    }
    if (!visibleQs.length) {
      return { status: 'NO_Q', qids: [], progress, message: '표시 문항 없음 (로딩 대기)' };
    }
    if (visibleQs.some((q) => /^(OUT|TXT_OUT|OVER|TXT_OVER|BAD|TXT_BAD)/i.test(q))) {
      return { status: 'TERMINAL', qids: visibleQs, progress, message: `중도종료/초과 화면(${visibleQs.join(', ')})` };
    }

    // DQ1 / DQ2 답례품 개인정보 동의 + 성명 + 010 전화번호 3칸
    if (visibleQs.includes('DQ1') || visibleQs.includes('DQ2')) {
      pickRadio('DQ1', 1);
      await sleep(160);
      const phoneDigits = String(rec.phone || '').replace(/\D/g, '');
      const dq2Box = document.querySelector('[question-name="DQ2"]');
      let phoneFilled = false;
      if (dq2Box) {
        const nameInp = dq2Box.querySelector('input[data-column="TEXT_1"], #DQ2_TEXT_1, input[data-type="TEXT"], input[type="text"]');
        if (nameInp) {
          nameInp.removeAttribute('disabled');
          setInputVal(nameInp, rec.name);
        }
        if (/^010\d{8}$/.test(phoneDigits)) {
          let n1 = dq2Box.querySelector('input[data-column="NUMBER_1"], #DQ2_NUMBER_1');
          let n2 = dq2Box.querySelector('input[data-column="NUMBER_2"], #DQ2_NUMBER_2');
          let n3 = dq2Box.querySelector('input[data-column="NUMBER_3"], #DQ2_NUMBER_3');
          if (!n1 || !n2 || !n3) {
            const nums = dq2Box.querySelectorAll('input[data-type="NUMBER"], input[type="number"], input[type="tel"]');
            if (nums.length >= 3) { n1 = n1 || nums[0]; n2 = n2 || nums[1]; n3 = n3 || nums[2]; }
            else {
              const allInps = Array.from(dq2Box.querySelectorAll('input')).filter((el) => el !== nameInp && el.type !== 'radio' && el.type !== 'checkbox');
              if (allInps.length >= 3) { n1 = n1 || allInps[0]; n2 = n2 || allInps[1]; n3 = n3 || allInps[2]; }
            }
          }
          if (n1 && n2 && n3) {
            n1.removeAttribute('disabled'); n2.removeAttribute('disabled'); n3.removeAttribute('disabled');
            setInputVal(n1, phoneDigits.slice(0, 3));
            setInputVal(n2, phoneDigits.slice(3, 7));
            setInputVal(n3, phoneDigits.slice(7, 11));
            phoneFilled = true;
          }
        }
      }
      if (!phoneFilled) {
        return { status: 'ERROR', qids: visibleQs, progress, message: `DQ2 휴대폰번호 입력 실패 (${rec.phone || '미등록'})` };
      }
      return { status: 'FILLED', qids: visibleQs, progress: 0.985, message: `DQ2 입력 완료(${rec.name} / ${rec.phone})` };
    }

    // DDQ 최종 조사원 응답 사항 (완료 직전 관문)
    if (visibleQs.includes('DDQ')) {
      pickRadio('DDQ', rec.ddq);
      await sleep(160);
      let filledOrg = '';
      if (rec.ddq === 1) {
        const orgVal = String(rec.ddq_org || '').trim();
        const ddqBox = document.querySelector('[question-name="DDQ"]');
        const etcInp = ddqBox && ddqBox.querySelector('input[data-type="TEXT"], input[type="text"], input.input-etc');
        if (etcInp && orgVal) {
          etcInp.removeAttribute('disabled');
          setInputVal(etcInp, orgVal);
          filledOrg = orgVal;
        }
      }
      return {
        status: 'DDQ_READY',
        qids: visibleQs,
        progress: 0.995,
        message: rec.ddq === 1 ? `DDQ 센터 기관리스트(${filledOrg || rec.ddq_org}) 입력 완료` : 'DDQ 자체리스트(2번) 선택 완료'
      };
    }

    const filled = [];
    for (let idx = 0; idx < visibleQs.length; idx++) {
      const qn = visibleQs[idx];
      if (qn === 'TITLE' || qn === 'DESC' || qn === 'DESC3') { filled.push(qn); continue; }
      if (qn === 'QQ' || qn === 'A6_1' || qn === 'B1' || qn === 'C1_1') continue;

      if (qn === 'QQ1') { await fillQQ1Depth(); filled.push('QQ1'); continue; }
      if (qn === 'QQ2') { pickRadio('QQ2', rec.qq2); filled.push('QQ2'); continue; }
      if (qn === 'QQ3') { pickRadio('QQ3', rec.qq3); filled.push('QQ3'); continue; }
      if (qn === 'QQ4') {
        const b4 = document.querySelector('[question-name="QQ4"]');
        const n4 = b4 ? b4.querySelectorAll('input[data-type="NUMBER"], input[type="number"], input[type="text"]') : [];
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
        if (rec.qq8 === 1) { pickRadio('QQ9', rec.qq9 || 2); filled.push('QQ9'); }
        filled.push('QQ8'); continue;
      }
      if (qn === 'QQ9') { if (rec.qq8 === 1) pickRadio('QQ9', rec.qq9 || 2); filled.push('QQ9'); continue; }
      if (qn === 'QQ10') { pickRadio('QQ10', rec.qq10); filled.push('QQ10'); continue; }
      if (qn === 'QQ11') { pickRadio('QQ11', Math.min(3, rec.qq11)); filled.push('QQ11'); continue; }
      if (qn === 'QQ12') {
        pickRadio('QQ12', rec.qq12);
        await sleep(140);
        if (rec.qq12 === 2) {
          const hrs = rec.qq13 || 120;
          const inp13Now = document.querySelector('[question-name="QQ13"] input[data-type="NUMBER"], [question-name="QQ13"] input[type="number"], [question-name="QQ13"] input[type="text"], input[qname="QQ13"]');
          if (inp13Now) { inp13Now.removeAttribute('disabled'); setInputVal(inp13Now, hrs); filled.push(`QQ13(${hrs}h)`); }
        }
        filled.push('QQ12'); continue;
      }
      if (qn === 'QQ13') {
        if (rec.qq12 === 2) {
          const hrs2 = rec.qq13 || 120;
          const inp13 = document.querySelector('[question-name="QQ13"] input[data-type="NUMBER"], [question-name="QQ13"] input[type="number"], [question-name="QQ13"] input[type="text"], input[qname="QQ13"]');
          if (inp13) { inp13.removeAttribute('disabled'); setInputVal(inp13, hrs2); }
        }
        filled.push('QQ13'); continue;
      }
      if (qn === 'QQ14') {
        const inp14 = document.querySelector('[question-name="QQ14"] input');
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
          if ((rec.proxy.qq17 || 1) === 1) pickRadio('QQ19', rec.proxy.qq19 || 1);
          else pickRadio('QQ20', rec.proxy.qq20 || 1);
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

      if (qn === 'SQ') {
        pickRadio('SQ', rec.sq.sq);
        await sleep(80);
        if (rec.sq.sq === 2) {
          const sqNum = document.querySelector('[question-name="SQ"] input[type="number"], [question-name="SQ"] input.input-etc');
          if (sqNum) setInputVal(sqNum, rec.sq.cnt);
        }
        filled.push('SQ'); continue;
      }
      if (qn === 'SQQ') { await fillSQQ(); filled.push('SQQ'); continue; }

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

      if (qn === 'B1_1' || qn === 'B1_3' || qn === 'B1_5' || qn === 'B1_7') {
        const hasDiff = (rec.a3 === 1 || qn === 'B1_3' || qn === 'B1_5') ? 1 : 2;
        pickRadio(qn, hasDiff);
        await sleep(100);
        if (hasDiff === 1) {
          const subQ = { B1_1: 'B1_2', B1_3: 'B1_4', B1_5: 'B1_6', B1_7: 'B1_8' }[qn];
          pickChecks(subQ, getB1Difficulties());
          filled.push(subQ);
        }
        filled.push(qn); continue;
      }
      if (qn === 'B1_2' || qn === 'B1_4' || qn === 'B1_6' || qn === 'B1_8') {
        const bWrap = document.querySelector(`[question-name="${qn}"]`);
        if (bWrap && isVisible(bWrap)) { pickChecks(qn, getB1Difficulties()); filled.push(qn); }
        continue;
      }
      if (qn === 'B2') { pickRadio('B2', rec.b2); filled.push('B2'); continue; }
      if (/^B[3-9]$/.test(qn)) { fillBMatrix(qn); filled.push(qn); continue; }

      if (qn === 'C1') { await fillC1AndC1_1(); filled.push('C1'); continue; }
      if (qn === 'C2') { pickRadio('C2', rec.c2); filled.push('C2'); continue; }
      if (qn === 'C3') { fillC3(); filled.push('C3'); continue; }
      if (qn === 'C4') { pickRadio('C4', rec.c4); filled.push('C4'); continue; }
      if (qn === 'C4_1') { pickRadio('C4_1', rec.c4_sub); filled.push('C4_1'); continue; }
      if (qn === 'C4_2') { pickRadio('C4_2', rec.c4_sub); filled.push('C4_2'); continue; }
      if (qn === 'C5') { pickRadio('C5', rec.c5); filled.push('C5'); continue; }
      if (qn === 'C6') { pickRadio('C6', rec.c6); filled.push('C6'); continue; }
      if (qn === 'C6_1') { pickChecks('C6_1', rec.c6_1.length ? rec.c6_1 : [6]); filled.push('C6_1'); continue; }

      if (qn === 'D1') { fillD1(); filled.push('D1'); continue; }
      if (qn === 'D1_1') { pickChecks('D1_1', rec.qq21 === 1 ? [2, 4] : [5, 4]); filled.push('D1_1'); continue; }
      if (qn === 'D1_2') { pickChecks('D1_2', [1, 4]); filled.push('D1_2'); continue; }
      if (qn === 'D1_3') { pickRadio('D1_3', rec.a3 === 1 ? 2 : 3); filled.push('D1_3'); continue; }
      if (qn === 'D1_4') { pickRadio('D1_4', rec.a1_r === 2 ? 4 : 2); filled.push('D1_4'); continue; }
      if (qn === 'D1_5') { pickRadio('D1_5', rec.a1_r === 4 || rec.a1_r === 2 ? 5 : 4); filled.push('D1_5'); continue; }
      if (qn === 'D2') { fillD2(); filled.push('D2'); continue; }
      if (qn === 'D2_1') { pickChecks('D2_1', rec.d2_1); filled.push('D2_1'); continue; }

      if (qn === 'E1') { fillE1(); filled.push('E1'); continue; }
      if (qn === 'E2') { pickRadio('E2', rec.e2); filled.push('E2'); continue; }
      if (qn === 'E3') {
        const knowsFire = (rec.a1_r <= 3 && rec.qq6 === 2 && (!rec.d1_none || (rec.a3 === 2 && detOffset(rec.uid + 'e3f', 3) === 0)));
        const knowsHeat = (rec.a1_r <= 3 && detOffset(rec.uid + 'e3h', 5) === 0);
        for (let e3v = 1; e3v <= 5; e3v++) {
          let e3Ans = 2;
          if (e3v === 5 && knowsFire) e3Ans = 1;
          else if (e3v === 2 && knowsHeat) e3Ans = 1;
          else if (e3v === 1 && !rec.d1_none && rec.a3 === 2 && detOffset(rec.uid + 'e3r', 2) === 0) e3Ans = 1;
          pickRadiosetCell('E3', e3v, e3Ans);
        }
        filled.push('E3'); continue;
      }
      if (qn === 'E4') {
        const knowsFireRoute = (rec.a1_r <= 3 && rec.qq6 === 2 && (!rec.d1_none || (rec.a3 === 2 && detOffset(rec.uid + 'e3f', 3) === 0)) && detOffset(rec.uid + 'e4f', 2) === 0);
        for (let e4v = 1; e4v <= 3; e4v++) {
          pickRadiosetCell('E4', e4v, (e4v === 3 && knowsFireRoute) ? 1 : 2);
        }
        filled.push('E4'); continue;
      }
      if (qn === 'E5') {
        let mob = rec.a3 === 1 ? (rec.a1_r === 1 ? 2 : (rec.a1_r === 4 ? 2 : 3)) : 3;
        if (rec.a9 <= 3) mob = 1;
        for (let e5v = 1; e5v <= 5; e5v++) pickRadiosetCell('E5', e5v, mob);
        filled.push('E5'); continue;
      }
      if (qn === 'E6') { fillE6(); filled.push('E6'); continue; }
      if (qn === 'E7_1') { pickRadio('E7_1', rec.e7_1); filled.push('E7_1'); continue; }
      if (qn === 'E7_1_1') { pickRadio('E7_1_1', rec.e7_1_1 || 1); filled.push('E7_1_1'); continue; }
      if (qn === 'E8') { pickRadio('E8', rec.e8); filled.push('E8'); continue; }
      if (qn === 'E9') { pickRadio('E9', rec.e9); filled.push('E9'); continue; }
      if (qn === 'E9_1') {
        pickRadio('E9_1', 1);
        await sleep(60);
        const e9Num = document.querySelector('[question-name="E9_1"] input[type="number"], [question-name="E9_1"] input.input-etc');
        if (e9Num) setInputVal(e9Num, rec.e9_1);
        filled.push('E9_1'); continue;
      }
      if (qn === 'E9_2') { pickRadio('E9_2', rec.e9c[0][0]); filled.push('E9_2'); continue; }
      if (qn === 'E9_2_2') { pickRadio('E9_2_2', (rec.e9c[1] || rec.e9c[0])[0]); filled.push('E9_2_2'); continue; }
      if (qn === 'E9_2_3') { pickRadio('E9_2_3', (rec.e9c[2] || rec.e9c[1] || rec.e9c[0])[0]); filled.push('E9_2_3'); continue; }
      if (qn === 'E9_3' || qn === 'E9_7' || qn === 'E9_11') {
        const baseConn = qn === 'E9_3' ? (detOffset(rec.uid + qn, 3) === 0 ? 3 : 4) : (2 + detOffset(rec.uid + qn, 3));
        pickRadio(qn, clampNum(baseConn, 2, 4));
        filled.push(qn); continue;
      }
      if (qn === 'E9_4' || qn === 'E9_8' || qn === 'E9_12') {
        const ci = qn === 'E9_4' ? 0 : (qn === 'E9_8' ? 1 : 2);
        const minInp = document.querySelector(`[question-name="${qn}"] input`);
        if (minInp) setInputVal(minInp, (rec.e9c[ci] || [8, 25])[1]);
        filled.push(qn); continue;
      }
      if (qn === 'E9_5' || qn === 'E9_9' || qn === 'E9_13') {
        // 재난 대비책 논의 경험: 현실 반영(1전혀없다/2거의없다 위주, 일부만 3어느정도있다)
        const discPick = qn === 'E9_5'
          ? (detOffset(rec.uid + qn, 4) === 0 ? 3 : (1 + detOffset(rec.uid + qn + 'b', 2)))
          : (1 + detOffset(rec.uid + qn, 2));
        pickRadio(qn, clampNum(discPick, 1, 3));
        filled.push(qn); continue;
      }
      if (qn === 'E9_6' || qn === 'E9_10' || qn === 'E9_14') {
        const coopPick = (detOffset(rec.uid + qn, 5) === 0) ? 2 : (3 + detOffset(rec.uid + qn + 'c', 2));
        pickRadio(qn, clampNum(coopPick, 2, 4));
        filled.push(qn); continue;
      }
      if (qn === 'E10') {
        pickRadiosetCell('E10', 1, (rec.sq.sq === 1 && detOffset(rec.uid + 'e10_1', 3) === 0) ? 2 : 1);
        pickRadiosetCell('E10', 2, (rec.qq11 === 1 || detOffset(rec.uid + 'e10_2', 3) === 0) ? 2 : 1);
        pickRadiosetCell('E10', 3, (rec.a1_r === 5 && detOffset(rec.uid + 'e10_3', 2) === 0) ? 2 : 1);
        filled.push('E10'); continue;
      }
      if (qn === 'E11') {
        pickRadiosetCell('E11', 1, (rec.sq.sq === 1 && detOffset(rec.uid + 'e11_1', 4) === 0) ? 2 : 1);
        pickRadiosetCell('E11', 2, ((rec.a1_r === 5 || rec.sq.sq === 1) && detOffset(rec.uid + 'e11_2', 2) === 0) ? 2 : 1);
        filled.push('E11'); continue;
      }
      if (qn === 'E12_1' || qn === 'E12_2') {
        const baseLone = (rec.a1_r === 5 || rec.sq.sq === 1) ? 3 : 2;
        const jitter = detOffset(rec.uid + qn, 3) - 1;
        pickRadio(qn, clampNum(baseLone + jitter, 1, 4));
        filled.push(qn); continue;
      }
      if (qn === 'E12_3' || qn === 'E12_4' || qn === 'E12_5' || qn === 'E12_6') {
        const baseSup = rec.sq.sq === 1 ? 2 : 3;
        const jitter = detOffset(rec.uid + qn, 3) - 1;
        pickRadio(qn, clampNum(baseSup + jitter, 1, 4));
        filled.push(qn); continue;
      }

      if (qn === 'F1') { pickRadio('F1', rec.f1); filled.push('F1'); continue; }
      if (qn === 'F2_1_1') { pickRadio('F2_1_1', rec.f2_1_1 || 3); filled.push('F2_1_1'); continue; }
      if (qn === 'F2_1_2') { pickChecks('F2_1_2', rec.f2_1_2); filled.push('F2_1_2'); continue; }
      if (qn === 'F2_1_3') { await fillF2Matrix('F2_1_3'); filled.push('F2_1_3'); continue; }
      if (qn === 'F2_1_4') { pickChecks('F2_1_4', rec.f2_1_4); filled.push('F2_1_4'); continue; }
      if (qn === 'F2_2_1') { pickRadio('F2_2_1', rec.f2_1_1 === 3 ? 4 : 3); filled.push('F2_2_1'); continue; }
      if (qn === 'F2_2_2') { pickChecks('F2_2_2', [2]); filled.push('F2_2_2'); continue; }
      if (qn === 'F2_2_3') { await fillF2Matrix('F2_2_3'); filled.push('F2_2_3'); continue; }
      if (qn === 'F2_2_4') { pickChecks('F2_2_4', [1]); filled.push('F2_2_4'); continue; }
      if (/^F2_[12]_(?:[5-9]|1[0-7])_1$/.test(qn)) { pickRadio(qn, qn.includes('_5_1') ? 2 : 1); filled.push(qn); continue; }
      if (/^F2_[12]_(?:[5-9]|1[0-7])_2$/.test(qn)) { pickRadio(qn, 2); filled.push(qn); continue; }
      if (/^F2_[12]_1[89]$/.test(qn)) { pickRadio(qn, 3); filled.push(qn); continue; }
      if (qn === 'F3') { pickRadio('F3', rec.f3); filled.push('F3'); continue; }

      if (qn === 'G1') { await fillG1Grade(); filled.push('G1'); continue; }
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
      if (qn === 'G15' || qn === 'G16') { fillGMatrix(qn); filled.push(qn); continue; }
      if (qn === 'G17') {
        // 국가·지자체 대응 장애특성 반영도: 1(매우 그렇지 않다 ~25%), 2(그렇지 않다 ~55%), 3(그렇다 ~20%) 자연 분산
        const g17Mod = detOffset(rec.uid + 'g17', 10);
        const g17Val = (g17Mod <= 2) ? 1 : (g17Mod <= 7 ? 2 : 3);
        pickRadio('G17', g17Val);
        filled.push('G17'); continue;
      }
      if (qn === 'G18') { pickRadio('G18', rec.g18); filled.push('G18'); continue; }
      if (qn === 'G19') {
        const ta = document.querySelector('[question-name="G19"] textarea, textarea[qname="G19"]');
        if (ta) setInputVal(ta, rec.g19 || '');
        filled.push(rec.g19 ? 'G19' : 'G19(없음)'); continue;
      }
    }

    if (!filled.length) {
      return { status: 'UNKNOWN', qids: visibleQs, progress, message: `미매핑 문항 감지: ${visibleQs.join(', ')}` };
    }
    return { status: 'FILLED', qids: visibleQs, progress, message: `입력 완료(${filled.slice(0, 4).join(', ')}${filled.length > 4 ? ' 외 ' + (filled.length - 4) + '건' : ''})` };
  }, { rec });
}

export async function runMetrixDisabilitySurvey({
  slotData = {},
  policy = {},
  stopBeforeComplete = true,
  pacingMode = 'human',
  abortSignal = null,
  reportDir = '',
  emitLog = () => {},
  onProgress = () => {}
} = {}) {
  const uidStr = String(slotData.uid || '').trim();
  const baseRec = loadDisabilityCompactRecordByUid(uidStr);
  if (!baseRec) {
    return { success: false, error: `UID=${uidStr}에 해당하는 장애인 재난안전 응답 프로필을 찾을 수 없습니다.` };
  }

  // 사용자가 쿼터 DB에서 전화번호/기관명 등을 수정했다면 최신값 우선 반영
  const rec = {
    ...baseRec,
    phone: (slotData.phone && String(slotData.phone).trim()) ? String(slotData.phone).trim() : baseRec.phone,
    ddq_org: (slotData.orgInfo && String(slotData.orgInfo).trim()) ? String(slotData.orgInfo).trim() : baseRec.ddq_org
  };

  const surveyUrl = slotData.surveyUrl || rec.url || `${METRIX_DISABILITY_BASE_URL}${uidStr}`;
  const minDurSec = Math.max(60, Number(policy.targetDurationMinSec ?? 135));
  const maxDurSec = Math.max(minDurSec, Number(policy.targetDurationMaxSec ?? 175));
  const targetSec = minDurSec + (hashSeed(`${uidStr}_dur`) % Math.max(1, (maxDurSec - minDurSec + 1)));
  const isFastMode = (pacingMode === 'fast' || policy.pacingMode === 'fast');

  if (reportDir) {
    fs.mkdirSync(reportDir, { recursive: true });
  }

  const startMs = Date.now();
  const alerts = [];
  let browser = null;

  try {
    const launchOpts = resolveChromiumLaunchOptions({ headless: true }, chromium);
    browser = await chromium.launch(launchOpts);
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'ko-KR',
      timezoneId: 'Asia/Seoul'
    });
    const page = await context.newPage();

    page.on('dialog', async (dialog) => {
      const msg = dialog.message();
      alerts.push(msg);
      emitLog(`[ALERT] 🔔 ${msg}`, 'warn');
      try {
        await dialog.accept();
      } catch (err) {
        emitLog(`[ALERT accept 오류] ${err.message}`, 'warn');
      }
    });

    const isNavContextError = (err) => {
      const m = String(err?.message || '');
      return m.includes('Execution context was destroyed')
        || m.includes('Cannot find context with specified id')
        || m.includes('Target closed')
        || m.includes('frame was detached');
    };

    const safeReadPageState = async () => {
      try {
        return await page.evaluate(() => {
          const blocker = document.getElementById('joinProcessBlocker');
          const blockerText = blocker ? String(blocker.innerText || blocker.textContent || '').trim() : '';
          const cannotEl = document.querySelector('.cannot-join');
          const cannotVisible = cannotEl && !cannotEl.classList.contains('display-none');
          const cannotText = cannotVisible ? String(cannotEl.innerText || '').trim() : '';
          const nodes = document.querySelectorAll('[question-name]');
          const visibleQs = [];
          nodes.forEach((el) => {
            const st = window.getComputedStyle(el);
            if (st && st.display !== 'none' && st.visibility !== 'hidden' && (el.offsetParent !== null || st.position === 'fixed')) {
              const qn = el.getAttribute('question-name');
              if (qn && !visibleQs.includes(qn)) visibleQs.push(qn);
            }
          });
          const bodyTxt = String(document.body?.innerText || '').trim();
          const toastTxt = Array.from(document.querySelectorAll('.toast-message, .jq-toast-single, .target-warning'))
            .map((el) => String(el.innerText || el.textContent || '').trim())
            .filter(Boolean)
            .slice(0, 3)
            .join(' / ');
          return {
            url: window.location.href,
            blockerText,
            cannotText,
            visibleQs,
            isDoneText: bodyTxt.includes('조사에 참여해 주셔서 대단히 감사합니다') || bodyTxt.includes('설문이 완료되었습니다'),
            toastTxt
          };
        });
      } catch (err) {
        if (isNavContextError(err)) return { navigating: true };
        throw err;
      }
    };

    const clickMetrixNextButton = async (sigLabel) => {
      // 메트릭스 Save.js의 blockUI 및 pure-button-disabled 해제 대기
      for (let w = 0; w < 40; w++) {
        const ready = await page.evaluate(() => {
          const hasBlock = Boolean(document.querySelector('.blockUI.blockOverlay'));
          const btn = document.querySelector('#next, button#next');
          if (!btn) return { exists: false, ready: false };
          const st = window.getComputedStyle(btn);
          const vis = st && st.display !== 'none' && st.visibility !== 'hidden' && (btn.offsetParent !== null || st.position === 'fixed');
          const disabled = btn.disabled || btn.classList.contains('pure-button-disabled');
          return { exists: true, visible: vis, ready: vis && !disabled && !hasBlock };
        }).catch((err) => {
          if (isNavContextError(err)) return { navigating: true, ready: false };
          throw err;
        });
        if (ready.navigating) return true;
        if (ready.ready) break;
        await sleep(150);
      }

      const nextBtn = page.locator('#next:visible, button#next:visible').first();
      if (await nextBtn.count()) {
        try {
          await nextBtn.scrollIntoViewIfNeeded({ timeout: 4000 });
          await nextBtn.click({ timeout: 8000 });
          return true;
        } catch (clickErr) {
          emitLog(`[#next Playwright 클릭 폴백(${sigLabel})] ${clickErr.message}`, 'warn');
        }
      }

      // DOM 직접 클릭 폴백 (템퍼몽키 스크립트와 동일 방식)
      const domClicked = await page.evaluate(() => {
        const btn = document.querySelector('#next, button#next');
        if (!btn) return false;
        btn.scrollIntoView({ block: 'center' });
        btn.click();
        return true;
      }).catch((err) => {
        if (isNavContextError(err)) return true;
        throw err;
      });
      return Boolean(domClicked);
    };

    emitLog(`설문 접속: [${rec.id} · UID=${uidStr}] ${rec.name} (${rec.a1_rl}/${rec.a3_l}, ${rec.ddq === 1 ? '센터:' + rec.ddq_org : '자체'}) 목표=${isFastMode ? '고속' : formatMinSec(targetSec)}`);
    onProgress({ step: '접속', percent: 2, message: `[${rec.id}] ${rec.name} (UID=${uidStr}) 설문 로딩 중...` });

    await page.goto(surveyUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });

    // 메트릭스 초기 JS 리다이렉트(/?ACCESS_KEY=...&UID=... -> /Join/index.html) 및 첫 문항 AJAX 로드 안전 대기 (최대 25초)
    let bootReady = false;
    for (let bootTry = 0; bootTry < 50; bootTry++) {
      if (abortSignal?.aborted) {
        emitLog('사용자 중지 요청으로 안전 종료합니다.', 'warn');
        return { success: false, aborted: true, error: '사용자 중지 요청' };
      }
      await sleep(500);
      const st = await safeReadPageState();
      if (st.navigating) continue;
      if (st.blockerText) {
        emitLog(`🚫 메트릭스 접속 차단 화면: ${st.blockerText}`, 'warn');
        return { success: false, error: `메트릭스 접속 거부: ${st.blockerText}`, uid: uidStr, alerts };
      }
      if (st.cannotText) {
        emitLog(`🚫 설문 참여 불가 화면: ${st.cannotText}`, 'warn');
        return { success: false, error: `설문 참여 불가: ${st.cannotText}`, uid: uidStr, alerts };
      }
      if (st.visibleQs.length > 0 || st.isDoneText) {
        bootReady = true;
        await sleep(300);
        break;
      }
    }
    if (!bootReady) {
      const errShot = reportDir ? path.join(reportDir, `uid_${uidStr}_boot_timeout.png`) : '';
      if (errShot) await page.screenshot({ path: errShot, fullPage: true });
      return {
        success: false,
        error: `초기 설문 문항 로드 시간 초과 (URL: ${page.url()}, Alert: ${alerts[alerts.length - 1] || '없음'})`,
        uid: uidStr,
        screenshotPath: errShot,
        alerts
      };
    }

    let lastSig = '';
    let repeatCount = 0;
    let stepCount = 0;
    let noQCount = 0;
    const MAX_STEPS = 200;

    while (stepCount < MAX_STEPS) {
      if (abortSignal?.aborted) {
        emitLog('사용자 중지 요청으로 안전 종료합니다.', 'warn');
        return { success: false, aborted: true, error: '사용자 중지 요청' };
      }

      let res;
      try {
        res = await fillCurrentMetrixDisabilityPage(page, rec);
      } catch (evalErr) {
        if (isNavContextError(evalErr)) {
          emitLog(`↻ 페이지 전환 중 컨텍스트 갱신 대기 (${evalErr.message.slice(0, 60)})`);
          await sleep(800);
          continue;
        }
        throw evalErr;
      }

      const elapsedSec = Math.floor((Date.now() - startMs) / 1000);
      const pct = Math.min(99, Math.max(3, Math.round((res.progress || 0.05) * 100)));

      if (res.status === 'NO_Q') {
        noQCount += 1;
        await sleep(500);
        if (noQCount >= 30) {
          const stNow = await safeReadPageState();
          const detail = stNow.blockerText || stNow.cannotText || stNow.toastTxt || alerts[alerts.length - 1] || '없음';
          return { success: false, error: `설문 문항 DOM이 로드되지 않았습니다. (상세: ${detail})`, uid: uidStr, elapsedSec, alerts };
        }
        continue;
      }
      noQCount = 0;
      stepCount += 1;

      if (res.status === 'COMPLETED') {
        let shotPath = '';
        if (reportDir) {
          shotPath = path.join(reportDir, `uid_${uidStr}_complete.png`);
          await page.screenshot({ path: shotPath, fullPage: true });
        }
        emitLog(`🎉 [설문 최종 완료] ${rec.name} (UID=${uidStr}, 소요 ${formatMinSec(elapsedSec)}, ${stepCount}단계)`);
        onProgress({ step: '완료', percent: 100, message: `${rec.name} 100% 완료 (${formatMinSec(elapsedSec)})` });
        return {
          success: true,
          completed: true,
          stoppedAtDdq: false,
          uid: uidStr,
          elapsedSec,
          elapsedLabel: formatMinSec(elapsedSec),
          steps: stepCount,
          screenshotPath: shotPath,
          alerts
        };
      }

      if (res.status === 'TERMINAL') {
        emitLog(`🏁 중도종료/초과 화면 감지: ${res.message}`, 'warn');
        return { success: false, terminal: true, error: res.message, uid: uidStr, elapsedSec, alerts };
      }

      if (res.status === 'ERROR' || res.status === 'UNKNOWN') {
        emitLog(`❌ 진행 불가: ${res.message}`, 'warn');
        return { success: false, error: res.message, uid: uidStr, elapsedSec, alerts };
      }

      // DDQ 최종 관문 처리 (원칙 10: stopBeforeComplete=true이면 절대 최종 제출 클릭 금지!)
      if (res.status === 'DDQ_READY') {
        if (!isFastMode && elapsedSec < targetSec) {
          const waitRem = Math.min(90, targetSec - elapsedSec);
          emitLog(`⏳ 목표 소요시간(${formatMinSec(targetSec)}) 충족을 위해 DDQ에서 ${waitRem}초 자연 대기...`);
          onProgress({ step: 'DDQ', percent: 99, message: `목표 시간 맞추는 중... (${waitRem}초 대기)` });
          for (let w = 0; w < waitRem; w++) {
            if (abortSignal?.aborted) return { success: false, aborted: true, error: '사용자 중지 요청' };
            await sleep(1000);
          }
        }
        const finalElapsedSec = Math.floor((Date.now() - startMs) / 1000);
        let shotPath = '';
        if (reportDir) {
          shotPath = path.join(reportDir, `uid_${uidStr}_ddq_${stopBeforeComplete ? 'safe_wait' : 'before_submit'}.png`);
          await page.screenshot({ path: shotPath, fullPage: true });
        }

        if (stopBeforeComplete) {
          emitLog(`🛑 [DDQ 완료 직전 안전 대기] ${res.message} (소요 ${formatMinSec(finalElapsedSec)})`);
          onProgress({ step: 'DDQ 안전대기', percent: 99, message: `${rec.name} DDQ 완료 직전 안전 대기 (${formatMinSec(finalElapsedSec)})` });
          return {
            success: true,
            completed: false,
            stoppedAtDdq: true,
            uid: uidStr,
            elapsedSec: finalElapsedSec,
            elapsedLabel: formatMinSec(finalElapsedSec),
            steps: stepCount,
            screenshotPath: shotPath,
            alerts
          };
        }

        // 사용자가 명시적으로 안전가드를 해제한 경우에만 최종 제출 클릭
        emitLog(`🚀 [최종 제출] ${res.message} ➔ #next 클릭`);
        await clickMetrixNextButton('DDQ');
        await sleep(2200);
        continue;
      }

      // 일반 문항 진행
      const sig = (res.qids || []).join(',');
      if (sig && sig === lastSig) {
        repeatCount += 1;
      } else {
        lastSig = sig;
        repeatCount = 0;
      }
      if (repeatCount >= 3) {
        const errShot = reportDir ? path.join(reportDir, `uid_${uidStr}_trap_${sig.slice(0, 20)}.png`) : '';
        if (errShot) await page.screenshot({ path: errShot, fullPage: true });
        const diagState = await safeReadPageState();
        const diagMsg = diagState.toastTxt || alerts[alerts.length - 1] || '없음';
        return {
          success: false,
          error: `동일 문항(${sig}) 3회 반복 트랩 (경고/Alert: ${diagMsg})`,
          uid: uidStr,
          elapsedSec,
          screenshotPath: errShot,
          alerts
        };
      }

      if (stepCount === 1 || stepCount % 10 === 0 || res.qids.includes('DQ2')) {
        emitLog(`[${stepCount}단계 · ${pct}% · ${formatMinSec(elapsedSec)}] ${res.message}`);
      }
      onProgress({ step: res.qids[0] || `P${stepCount}`, percent: pct, message: `[${rec.id}] ${res.message}` });

      // 적응형 인간형 페이싱 (자연스러운 2분15초~2분55초+)
      let waitMs = 250;
      if (!isFastMode) {
        const estTotalPages = rec.f1 >= 2 ? 110 : (rec.d1_none ? 90 : 96);
        const remPages = Math.max(1, Math.round((1 - (res.progress || 0.5)) * estTotalPages));
        const remMs = Math.max(0, (targetSec * 1000) - (Date.now() - startMs) - 3000);
        const rawWait = (remMs / remPages) - 550;
        const jitter = 0.8 + ((hashSeed(`${uidStr}_${sig}_${stepCount}`) % 41) / 100);
        waitMs = clamp(Math.round(rawWait * jitter), 320, 2800);
      }
      await sleep(waitMs);

      const clicked = await clickMetrixNextButton(sig);
      if (!clicked) {
        return { success: false, error: `다음(#next) 버튼을 찾을 수 없습니다 (${sig})`, uid: uidStr, elapsedSec, alerts };
      }

      // 다음 문항 전환 대기 (blockUI 해제 및 문항 서명 변화 감지)
      for (let t = 0; t < 60; t++) {
        await sleep(150);
        const stAfter = await safeReadPageState();
        if (stAfter.navigating) continue;
        if (stAfter.isDoneText) break;
        const nowSig = (stAfter.visibleQs || []).join(',');
        if (nowSig && nowSig !== sig) {
          await sleep(200);
          break;
        }
      }
    }

    return { success: false, error: `최대 단계(${MAX_STEPS}) 초과`, uid: uidStr, alerts };
  } catch (err) {
    emitLog(`❌ 런타임 오류: ${err.message}`, 'warn');
    return { success: false, error: err.message, uid: uidStr, alerts };
  } finally {
    if (browser) {
      await browser.close().catch((closeErr) => {
        console.warn('[MetrixDisabilityRunner] browser.close 경고:', closeErr.message);
      });
    }
  }
}
