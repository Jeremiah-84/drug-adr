"""FDA 라벨(영문)에서 이상반응과 신·간기능 정보를 규칙으로 추출합니다. AI를 쓰지 않습니다.

한국판(pipeline/extract.py)과 같은 문제 id·같은 4단계(4 높음 / 3 가능성 있음 / 2 낮음 / 1 매우 드묾)를 씁니다.
라벨에 % 수치가 있으면 수치로 단계를 정하고 (≥1% 높음, 0.1~1% 가능성 있음, 0.01~0.1% 낮음, <0.01% 매우 드묾),
수치가 없으면 문장 속 빈도 표현(most common, <1%, rare, postmarketing …)으로 정합니다.
화면에는 수치를 그대로 보여주지 않고 단계와 짧은 빈도 설명만 보여줍니다.
"""
import html, re

# (id, [영문 동의어 정규식]) — id·분류·이름은 pipeline/problems.py(한국판)와 같음
PROBLEMS_EN = {
 "renal_fx": [r"renal failure", r"kidney failure", r"acute kidney injury", r"kidney injury", r"renal injury", r"renal insufficiency",
              r"renal (function )?(impairment|deterioration)", r"(abnormal|decreased|worsening|impaired) renal function", r"renal function (abnormal|decreased)",
              r"(increased|elevated) (serum |blood )?creatinine", r"(serum |blood )?creatinine (increased|elevated)", r"\bBUN\b", r"blood urea", r"azotemia",
              r"(interstitial )?nephritis", r"nephrotoxicity", r"\bAKI\b"],
 "hyperK": [r"hyperkal[a]?emia", r"(increased|elevated) (serum )?potassium", r"potassium increased"],
 "hypoK": [r"hypokal[a]?emia", r"(decreased|low) (serum )?potassium", r"potassium decreased"],
 "hypoNa": [r"hyponatr[a]?emia", r"\bSIADH\b", r"inappropriate (secretion of )?antidiuretic"],
 "proteinuria": [r"proteinuria", r"h[a]?ematuria", r"albuminuria"],
 "lft": [r"\bAST\b", r"\bALT\b", r"\bSGOT\b", r"\bSGPT\b", r"transaminase", r"aminotransferase", r"(liver|hepatic) enzymes?", r"liver function tests?", r"hepatic function (abnormal|tests?)",
         r"alkaline phosphatase", r"\bGGT\b", r"gamma[- ]glutamyl"],
 "hepatitis": [r"hepatitis", r"hepatotoxicity", r"(liver|hepatic|hepatocellular) (injury|damage|necrosis)", r"(liver|hepatic) failure", r"drug-induced liver"],
 "cholestasis": [r"jaundice", r"bilirubin", r"cholesta", r"hyperbilirubin"],
 "anemia": [r"an[a]?emia", r"h[a]?emoglobin (decreased|reduced)", r"decreased h[a]?emoglobin"],
 "thrombocytopenia": [r"thrombocytopenia", r"platelet count decreased", r"decreased platelet"],
 "leukopenia": [r"leukopenia", r"neutropenia", r"agranulocytosis", r"white blood cell count decreased"],
 "bleeding": [r"h[a]?emorrhage", r"bleeding", r"epistaxis", r"bruising", r"ecchymos"],
 "hypoglycemia": [r"hypoglyc[a]?emia"],
 "hyperglycemia": [r"hyperglyc[a]?emia", r"(increased|elevated) (blood )?glucose", r"blood glucose increased"],
 "uric": [r"hyperuric[a]?emia", r"uric acid (increased|elevated)", r"(increased|elevated) uric acid", r"\bgout\b"],
 "ck": [r"\bCPK\b", r"\bCK\b", r"creatine (phospho)?kinase", r"rhabdomyolysis", r"(?<![a-z])myopathy", r"(?<![a-z])myositis"],
 "lipid": [r"hypertriglycerid", r"triglycerides? (increased|elevated)", r"(increased|elevated) triglycerides?", r"hypercholesterol", r"(increased|elevated) (total )?cholesterol",
           r"cholesterol (increased|elevated)", r"hyperlipid"],
 "weight_gain": [r"weight (gain|increased?)", r"increased weight"],
 "dizziness": [r"dizziness", r"vertigo", r"light-?headedness"],
 "headache": [r"headache"],
 "edema": [r"(?<![a-z])(o)?edema(?! of the (face|lips|tongue|glottis|larynx))", r"peripheral swelling", r"swelling of the (legs|ankles|feet)"],
 "angioedema": [r"angio-?edema"],
 "cough": [r"\bcough"],
 "myalgia": [r"myalgia", r"muscle (cramps?|spasms?|pain|weakness)", r"musculoskeletal pain"],
 "arthralgia": [r"arthralgia", r"joint pain"],
 "fatigue": [r"fatigue", r"asthenia", r"malaise", r"tiredness"],
 "rash": [r"\brash", r"urticaria", r"pruritus", r"itching", r"\bhives\b"],
 "sjs": [r"stevens-?\s?johnson", r"toxic epidermal necrolysis", r"\bDRESS\b", r"drug reaction with eosinophilia"],
 "nausea": [r"nausea", r"vomiting"],
 "diarrhea": [r"diarrh[o]?ea"],
 "constipation": [r"constipation"],
 "dyspepsia": [r"dyspepsia", r"abdominal (pain|discomfort)", r"heartburn", r"epigastric (pain|discomfort)", r"stomach (pain|upset)"],
 "insomnia": [r"insomnia"],
 "somnolence": [r"somnolence", r"sedation", r"drowsiness"],
 "hypotension": [r"hypotension", r"orthostatic"],
 "bradycardia": [r"bradycardia"],
 "palpitation": [r"palpitations?", r"(?<!ventricular )(?<!supraventricular )tachycardia"],
 "urinary": [r"urinary (frequency|retention|hesitancy|urgency)", r"pollakiuria", r"dysuria", r"polyuria", r"nocturia", r"frequent urination"],
 "sexual": [r"erectile", r"impotence", r"libido", r"ejaculat", r"sexual dysfunction"],
 "flushing": [r"flushing"],
 "hair": [r"alopecia", r"hair loss"],
 "tinnitus": [r"tinnitus", r"hearing (loss|impairment)", r"deafness(?! \(MIDD)"],
 "vision": [r"blurred vision", r"vision blurred", r"visual (disturbance|impairment)", r"(abnormal|blurry) vision", r"vision abnormal"],
 "dry_mouth": [r"dry mouth", r"xerostomia", r"mouth dry"],
 "mood": [r"(?<!marrow )(?<!respiratory )(?<!CNS )(?<!myocardial )(?<!ST segment )(?<!ST-segment )(?<!nervous system )depression", r"anxiety", r"mood (changes?|swings?|altered)", r"agitation", r"nervousness"],
 "uti": [r"urinary tract infection", r"genital mycotic", r"vulvovaginal", r"genital (fungal )?infection"],
 "gi_bleed": [r"gastrointestinal (bleeding|h[a]?emorrhage)", r"\bGI bleed", r"(peptic|gastric|duodenal) ulcer", r"melena", r"h[a]?ematemesis"],
 "dyspnea": [r"dyspn[o]?ea", r"shortness of breath"],
 "neuropathy": [r"par[a]?esthesia", r"hyp[o]?[a]?esthesia", r"numbness", r"tingling", r"peripheral neuropathy"],
}
COMPILED = [(pid, [re.compile(s, re.I) for s in syns]) for pid, syns in PROBLEMS_EN.items()]

# 문장 속 빈도 표현 → 점수 (5 매우 흔함 … 1 매우 드묾, 0 빈도 불명)
FREQ = [
 (r"very common", 5, "Very common"),
 (r"very rare(ly)?", 1, "Very rare"),
 (r"most (common|frequent)(ly)?( reported)? adverse", 4, "Most common in trials"),
 (r"(incidence|frequency|rate|reported)[^.;]{0,30}(≥|>=|greater than or equal to|at least|more than|greater than|>)\s*(\d+(\.\d+)?)\s*%", None, ""),
 (r"(≥|>=)\s*(\d+(\.\d+)?)\s*%", None, ""),
 (r"(<|less than|fewer than)\s*(1|one)\s*(%|percent|in 100)", 3, "Infrequent (<1%)"),
 (r"(<|less than)\s*0\.1\s*%", 2, "Rare (<0.1%)"),
 (r"infrequent(ly)?|uncommon(ly)?", 3, "Infrequent"),
 (r"(?<!very )rare(ly)?\b", 2, "Rare"),
 (r"(?<!very )(frequent(ly)?|common(ly)?)\b", 4, "Common"),
 (r"post-?marketing|spontaneous(ly)? report|frequency (cannot|can not) be (reliably )?(established|estimated)|unknown frequency", 0, "Postmarketing (frequency unknown)"),
]
FREQ_RX = [(re.compile(rx, re.I), s, lab) for rx, s, lab in FREQ]

def clean(t):
    t = html.unescape(re.sub(r"<[^>]+>", " ", t or ""))
    return re.sub(r"\s+", " ", t).strip()

def sentences(t):
    return [s.strip() for s in re.split(r"(?<=[.;:])\s+(?=[A-Z0-9(•])|\s+(?=\d{1,2}\.\d{1,2}\s+[A-Z])", t) if s.strip()]

def pct_score(p):
    return 5 if p >= 10 else 4 if p >= 1 else 3 if p >= 0.1 else 2 if p >= 0.01 else 1

def pct_label(p):
    """정확한 수치 대신 범위로 (표의 열을 잘못 읽어도 크게 틀리지 않게)"""
    return ("Clinical trials ≥10%" if p >= 10 else "Clinical trials 1–10%" if p >= 1 else "Clinical trials <1%" if p >= 0.1 else "Clinical trials <0.1%")

def _freq_cue(text, pos):
    """term 위치 앞에서 가장 가까운 빈도 표현 (같은 문장 안)"""
    best = None
    for rx, sc, lab in FREQ_RX:
        for m in rx.finditer(text[:pos]):
            if best is None or m.start() > best[0]:
                if sc is None:
                    nums = [g for g in m.groups() if g and re.fullmatch(r"\d+(\.\d+)?", g)]
                    if not nums: continue
                    p = float(nums[-1]); best = (m.start(), pct_score(p), f"Reported in ≥{nums[-1]}% of patients")
                else:
                    best = (m.start(), sc, lab)
    return best

def _pct_after(text, end):
    m = re.match(r"[^,;.()%]{0,22}?\(?\s*(<\s*)?(\d+(?:\.\d+)?)\s*%", text[end:end + 40])
    if not m: return None
    v = float(m.group(2))
    if m.group(1): v = min(v, 0.5)   # "<1%"
    return v if v <= 100 else None

NEG_BEFORE = re.compile(r"(patients? with|history of|in the setting of|presence of|known|pre-?existing|underlying|treatment of|indicated for|for the treatment of)\s+(\w+\s+){0,3}$", re.I)

# 경고 항목에서 '증상'·'위험 인자' 나열은 이 약의 이상반응이 아니므로 뺌 (예: 젖산산증 증상 근육통·졸림, 위험 인자 신장애)
WARN_CTX = re.compile(r"symptoms (such as|include|including|of)|signs (and|or) symptoms|risk factors?|predispos|monitor (for|patients)", re.I)

NEG_LIST = re.compile(r"\b(no|not|without)\b[^.;]{0,40}\b(change|changes|effect|effects|differ\w*|alteration\w*|associated|increases?|abnormalit\w*)\b[^.;]{0,140}$", re.I)

def _match(rxs, t):
    for rx in rxs:
        for m in rx.finditer(t):
            if NEG_BEFORE.search(t[max(0, m.start() - 60):m.start()]):
                continue
            if NEG_LIST.search(t[max(0, m.start() - 180):m.start()]):
                continue   # "no clinically significant changes in … BUN, or creatinine" 같은 부정문
            if re.match(r"[^.;]{0,25}\b(was|were|has|have)( not|n't)\b", t[m.end():m.end() + 40]):
                continue
            return m
    return None

def _num(c):
    m = re.match(r"^\s*\d+\s*\(\s*(<\s*)?(\d+(?:\.\d+)?)\s*%?\s*\)", c)   # "n (%)"
    if not m: m = re.match(r"^\s*(<\s*)?(\d+(?:\.\d+)?)\s*%?\s*(\(|$)", c)
    if not m: return None
    v = float(m.group(2))
    if m.group(1): v = min(v, 0.5)
    return v if v <= 100 else None

CTRL = re.compile(r"placebo|vehicle|control|comparator|warfarin|enoxaparin|aspirin|standard|usual care", re.I)

def table_rows(tables, names=()):
    """adverse_reactions_table(HTML) → [(첫 칸 글, % 수치, 근거)]
    열 고르기: 머리글에 이 약 이름이 있는 열들 중 가장 큰 값 → 없으면 위약·대조약이 아닌 열 중 가장 큰 값 → 없으면 첫 수치 열"""
    out = []
    nrx = re.compile("|".join(re.escape(n) for n in names if n and len(n) >= 4), re.I) if any(n and len(n) >= 4 for n in names) else None
    for tb in tables or []:
        rows = []
        for row in re.findall(r"<tr[^>]*>(.*?)</tr>", tb, re.S | re.I):
            rows.append([clean(c) for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row, re.S | re.I)])
        head = {}
        for cells in rows[:4]:
            if sum(1 for c in cells[1:] if _num(c) is not None) >= max(1, len(cells) // 2): break
            for i, c in enumerate(cells): head[i] = head.get(i, "") + " " + c
        drug_cols = {i for i, h in head.items() if i and nrx and nrx.search(h) and not re.search(r"placebo", h, re.I)}
        ctrl_cols = {i for i, h in head.items() if i and CTRL.search(h) and i not in drug_cols}
        for cells in rows:
            if len(cells) < 2 or not cells[0] or len(cells[0]) > 90: continue   # 각주·정의 문장 줄은 뺌
            vals = [(i, _num(c)) for i, c in enumerate(cells) if i and _num(c) is not None]
            if not vals: continue
            if drug_cols and len(cells) == len(head) and any(i in drug_cols for i, _ in vals):
                v = max(x for i, x in vals if i in drug_cols)
            elif ctrl_cols and len(cells) == len(head) and any(i not in ctrl_cols for i, _ in vals):
                v = max(x for i, x in vals if i not in ctrl_cols)
            else:
                v = vals[0][1]
            out.append((cells[0], v, " | ".join(cells[:5])))
    return out

def extract_adr(lab, names=()):
    """{problem_id: [level, 빈도 설명, 근거 문장]}"""
    found = {}
    def put(pid, sc, label, ev, prio):
        cur = found.get(pid)
        key = (prio, sc if sc is not None else -1)
        if cur is None or key > cur[0]:
            found[pid] = (key, sc, label, ev)
    # 1) 임상시험 표의 % (가장 믿을 만함)
    for term, v, row in table_rows(lab.get("adverse_reactions_table"), names):
        for pid, rxs in COMPILED:
            if _match(rxs, term):
                put(pid, pct_score(v), pct_label(v), row, 3)
    # 2) 이상반응 본문
    ar = " ".join(lab.get("adverse_reactions") or [])
    ar = clean(ar)
    default = (None, "Frequency not stated")
    for s in sentences(ar):
        if re.search(r"post-?marketing|spontaneous", s[:160], re.I):
            default = (0, "Postmarketing (frequency unknown)")
        elif re.search(r"clinical (trials?|studies) experience", s[:120], re.I):
            default = (None, "Frequency not stated")
        for pid, rxs in COMPILED:
            m = _match(rxs, s)
            if not m: continue
            pct = _pct_after(s, m.end())
            if pct is not None:
                sc, label = pct_score(pct), pct_label(pct)
            else:
                cue = _freq_cue(s, m.start())
                sc, label = (cue[1], cue[2]) if cue else default
            a = max(0, m.start() - 70)
            ev = ("…" if a else "") + s[a:m.end() + 110] + ("…" if m.end() + 110 < len(s) else "")
            put(pid, sc, label, ev, 2 if sc is not None else 1)
    # 3) 박스 경고·경고 및 주의 (빈도 없이 기재)
    for k in ("boxed_warning", "warnings_and_cautions", "warnings"):
        w = clean(" ".join(lab.get(k) or []))
        for s in sentences(w):
            for pid, rxs in COMPILED:
                if pid in found: continue
                m = _match(rxs, s)
                if not m: continue
                if WARN_CTX.search(s[max(0, m.start() - 160):m.start()]): continue
                a = max(0, m.start() - 70)
                ev = ("…" if a else "") + s[a:m.end() + 110] + ("…" if m.end() + 110 < len(s) else "")
                put(pid, 0, "Listed in Boxed Warning" if k == "boxed_warning" else "Listed in Warnings and Precautions", ev, 0)
    res = {}
    for pid, (_, sc, label, ev) in found.items():
        lv = 3 if sc in (None, 0) else {5: 4, 4: 4, 3: 3, 2: 2, 1: 1}[sc]
        res[pid] = [lv, label, ev[:220]]
    return res

def adr_paragraphs(lab, cap=24000):
    """본문 직접 검색용 문장 (이상반응 + 경고). 크기를 제한함"""
    out, n = [], 0
    for k in ("adverse_reactions", "boxed_warning", "warnings_and_cautions", "warnings"):
        for s in sentences(clean(" ".join(lab.get(k) or []))):
            if len(s) < 15: continue
            s = s[:600]; out.append(s); n += len(s)
            if n > cap: return out
    return out

# ---- 신기능·간기능 ----
ORG = {"renal": r"renal (impairment|insufficiency|failure|disease|function)|kidney (disease|impairment|function)|creatinine clearance|\bCrCl\b|\bCLcr\b|\beGFR\b|\bGFR\b|dialysis|end-stage renal|\bESRD\b",
       "hepatic": r"hepatic (impairment|insufficiency|disease|failure|function)|liver (disease|impairment|function)|Child-?\s?Pugh|cirrhosis"}
ADJ = re.compile(r"reduc|adjust|decrease the (dose|dosage)|lower (starting )?(dose|dosage)|not (to )?exceed|maximum (recommended )?(daily )?(dose|dosage)|"
                 r"(dose|dosage) (should|must) be|every \d+ hours|once daily|\d+\s*mg", re.I)
NOADJ = re.compile(r"no (dose|dosage) (adjustment|modification|change)|(dose|dosage) adjustment is not (necessary|required|needed|recommended)|not (necessary|required) to adjust", re.I)
AVOID = re.compile(r"contraindicated|do not (use|administer)|should not be (used|administered|given)", re.I)
NOTREC = re.compile(r"not recommended|avoid (use|the use)", re.I)
ORDER = ["금기", "용량 조절", "주의", "조절 불필요"]

def extract_organ(lab):
    res = {}
    contra = sentences(clean(" ".join(lab.get("contraindications") or [])))
    dose = sentences(clean(" ".join(lab.get("dosage_and_administration") or [])))
    pops = sentences(clean(" ".join(lab.get("use_in_specific_populations") or []) + " " + " ".join(lab.get("precautions") or [])))
    warn = sentences(clean(" ".join(lab.get("warnings_and_cautions") or []) + " " + " ".join(lab.get("warnings") or [])))
    for org, rx in ORG.items():
        rx = re.compile(rx, re.I)
        tags, ev = [], []
        def add(tag, s):
            if tag not in tags: tags.append(tag)
            if s[:220] not in [e[1] for e in ev]: ev.append((tag, s[:220]))
        for s in contra:
            if rx.search(s): add("금기", s)
        for s in dose + pops:
            if not rx.search(s): continue
            if NOADJ.search(s): add("조절 불필요", s)
            elif AVOID.search(s): add("금기", s)
            elif ADJ.search(s): add("용량 조절", s)
            elif NOTREC.search(s): add("주의", s)
            else: add("주의", s)
        for s in warn:
            if rx.search(s) and (AVOID.search(s) or NOTREC.search(s) or ADJ.search(s)): add("주의", s)
        if "조절 불필요" in tags and "용량 조절" in tags: tags.remove("조절 불필요")
        if "조절 불필요" in tags and "금기" in tags: tags.remove("조절 불필요")
        tags = sorted(tags, key=ORDER.index)
        ev = sorted(ev, key=lambda e: ORDER.index(e[0]))[:3]
        res[org] = {"t": tags, "e": [[a, b[:200]] for a, b in ev]}
    return res
