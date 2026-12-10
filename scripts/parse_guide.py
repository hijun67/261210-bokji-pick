#!/usr/bin/env python3
"""2026 나에게 힘이 되는 복지서비스(보건복지부) PDF를 제도 단위로 파싱해 data/guide.json 을 만든다.

- 출처: 보건복지부·복지로가 매년 발간하는 공식 복지서비스 안내책자(2026년판, 383쪽)
- 각 제도의 Ⅰ대상 / Ⅰ내용 / Ⅰ방법 / Ⅰ문의 를 그대로 구조화하고, 페이지 머리말·쪽번호 같은
  인쇄물 잔여물만 제거한다. 내용은 임의로 요약하지 않는다.
- 대분류·태그는 제도명과 본문의 근거 표현으로만 붙인다(추측 금지).
"""
import json
import re
import sys
from collections import Counter

RAW = 'data/raw/guide_entries.json'
TABLES = 'data/raw/tables.json'
CHAPTERS = 'data/raw/chapters.json'
PDF = 'data/raw/2026-bokji-service-guide.pdf'
OUT = 'data/guide.json'

HEADER_PAT = [
    re.compile(r'^\d{2,3}\s+2026 나에게 힘이 되는 복지서비스$'),
    # 쪽머리·쪽나눔 문구
    re.compile(r'^(생활에 어려움을 겪고 계신가요\?|일자리를 찾고 계신가요\?|아이를 낳는 것도 키우는 것도 걱정이시죠\?|'
               r'건강에 문제가 있어 도움이 필요하신가요\?|어르신들, .*|법률·금융 지원이 필요하신가요\?|'
               r'국가를 위해 희생이나 공헌을 하셨나요\?|특수한 상황이나 어려운 입장이신가요\?|'
               r'생활이 어려운 사각지대에 놓여 있으신가요\?|복지가 궁금하신가요\?|복지서비스 가이드.*)$'),
    re.compile(r'^2026 나에게 힘이 되는 복지서비스$'),
    re.compile(r'^\d{2}\s+[가-힣ㆍ·\s]{2,12}$'),              # '02 생계 지원'
    re.compile(r'^[가-힣ㆍ·\s]{2,14}\s+\d{2,3}$'),            # '생계 지원  55'
    re.compile(r'^\d{2,3}$'),
    re.compile(r'^사업\s*[ⅠⅡ]?$'),
]

# 장(章) 이름 → 대표 부처
CHAPTER_ORG = {
    '생계 지원': '보건복지부',
    '취업 지원': '고용노동부',
    '임신･보육지원': '보건복지부',
    '임신·보육지원': '보건복지부',
    '청소년･청년 지원': '보건복지부',
    '청소년·청년 지원': '보건복지부',
    '보건의료 지원': '보건복지부',
    '노령층 지원': '보건복지부',
    '장애인 지원': '보건복지부',
    '보훈대상자 지원': '국가보훈부',
    '법률･금융 복지 지원': '법무부',
    '법률·금융 복지 지원': '법무부',
    '기타 위기별･상황별 지원': '보건복지부',
    '기타 위기별·상황별 지원': '보건복지부',
}

INSTITUTIONS = [
    ('국가보훈부', ['보훈', '국가유공자', '제대군인', '보훈급여']),
    ('고용노동부', ['고용24', '고용센터', '근로복지공단', '내일배움카드', '국민취업지원', '실업급여', '고용장려금', '일자리도약']),
    ('국토교통부', ['LH', '마이홈', '전세자금', '디딤돌', '보금자리론', '임대주택']),
    ('교육부', ['한국장학재단', '국가장학금', '교육급여']),
    ('중소벤처기업부', ['중소벤처기업부', '소상공인', '기업마당']),
    ('농림축산식품부', ['농림축산식품부농림사업정보', '농림축산식품부 ', '농림사업정보시스템']),
    ('보건복지부', ['보건복지상담센터', '복지로', '보건복지부']),
    ('여성가족부', ['여성가족부', '한부모가족', '아이돌봄']),
    ('기후에너지환경부', ['에너지바우처', '한국에너지공단', '탄소중립']),
    ('문화체육관광부', ['문화누리', '문화체육관광부', '한국문화예술위원회']),
    ('소상공인시장진흥공단', ['소상공인시장진흥공단', '소상공인24']),
    ('서민금융진흥원', ['서민금융진흥원', '햇살론', '미소금융', '신용회복']),
    ('근로복지공단', ['근로복지공단']),
    ('한국노인인력개발원', ['노인인력개발원', '노인일자리']),
    ('국민건강보험공단', ['건강보험공단', '국민건강보험']),
    ('국민연금공단', ['국민연금공단', '기초연금 누리집']),
    ('국세청', ['국세청', '홈택스', '장려금 상담센터']),
    ('신용회복위원회', ['신용회복위원회']),
    ('한국자산관리공사', ['한국자산관리공사', '캠코']),
    ('주택도시보증공사', ['주택도시보증공사', 'HUG']),
    ('한국주택금융공사', ['한국주택금융공사', '주택금융공사']),
    ('한국사회보장정보원', ['사회보장정보원']),
    ('소상공인시장진흥공단', ['소상공인시장진흥공단', '소상공인24']),
    ('창업진흥원', ['창업진흥원', 'K-Startup']),
    ('한국산업인력공단', ['한국산업인력공단', 'HRD']),
    ('한국고용정보원', ['한국고용정보원']),
    ('한국장학재단', ['한국장학재단']),
    ('서울주택도시공사', ['서울주택도시공사', 'SH공사']),
    ('한국에너지공단', ['한국에너지공단', '에너지바우처 통합상담센터']),
    ('한국문화예술위원회', ['한국문화예술위원회', '문화누리카드 고객지원센터']),
]

# 문의처·신청방법에 기관이 드러나지 않는 제도는 공식 주관기관을 직접 지정한다.
ORG_OVERRIDE = {
    '기초연금제도': '보건복지부',
    '근로장려금': '국세청',
    '자녀장려금': '국세청',
    '통합문화이용권(문화누리카드)': '문화체육관광부',
    '에너지바우처': '기후에너지환경부',
    '국민내일배움카드제': '고용노동부',
    '국민취업지원제도': '고용노동부',
    '청년월세 지원': '국토교통부',
    '주거급여(맞춤형급여)': '국토교통부',
}

# 신청 채널: 본문에 나오는 공식 온라인 창구
CHANNELS = [
    ('복지로(www.bokjiro.go.kr)', ['복지로'], 'https://www.bokjiro.go.kr'),
    ('정부24(www.gov.kr)', ['정부24'], 'https://www.gov.kr'),
    ('고용24(www.work24.go.kr)', ['고용24'], 'https://www.work24.go.kr'),
    ('홈택스(www.hometax.go.kr)', ['홈택스'], 'https://www.hometax.go.kr'),
    ('마이홈(www.myhome.go.kr)', ['마이홈'], 'https://www.myhome.go.kr'),
    ('아이사랑(www.childcare.go.kr)', ['아이사랑', '보육통합정보시스템'], 'https://www.childcare.go.kr'),
    ('국민연금공단(www.nps.or.kr)', ['국민연금공단', '국민연금'], 'https://www.nps.or.kr'),
    ('국민건강보험공단(www.nhis.or.kr)', ['건강보험공단', '국민건강보험'], 'https://www.nhis.or.kr'),
    ('LH청약플러스(apply.lh.or.kr)', ['LH', '한국토지주택공사'], 'https://apply.lh.or.kr'),
    ('한국장학재단(www.kosaf.go.kr)', ['한국장학재단'], 'https://www.kosaf.go.kr'),
    ('서민금융진흥원(www.kinfa.or.kr)', ['서민금융진흥원'], 'https://www.kinfa.or.kr'),
    ('근로복지공단(www.comwel.or.kr)', ['근로복지공단'], 'https://www.comwel.or.kr'),
    ('국가보훈부(www.mpva.go.kr)', ['국가보훈부', '보훈청'], 'https://www.mpva.go.kr'),
    ('에너지바우처(www.energyv.or.kr)', ['에너지바우처', '한국에너지공단'], 'https://www.energyv.or.kr'),
    ('문화누리카드(www.mnuri.kr)', ['문화누리'], 'https://www.mnuri.kr'),
    ('기업마당(www.bizinfo.go.kr)', ['기업마당'], 'https://www.bizinfo.go.kr'),
]

# ---------------------------------------------------------------- 태그 규칙
# (태그, 대분류, 제목·본문 정규식) — 위에서부터 먼저 걸리는 규칙을 쓴다.
TAG_RULES = [
    # 주거·자산
    ('youthrent', 'housing', r'청년월세|청년 월세'),
    ('youthsaving', 'housing', r'청년미래적금|청년도약계좌|청년내일저축|자산형성|디딤씨앗|희망키움|내일저축'),
    ('newlywedhousing', 'housing', r'신혼부부.*(주택|임대|전세|주거)|신혼부부.?전세'),
    ('youthhousing', 'housing', r'청년.*(임대|주거|전세|주택)|행복주택|청년주택'),
    ('lowincomehousing', 'housing', r'주거급여|영구임대|국민임대|매입임대|전세임대|주거취약|긴급 ?주거|주거안정|월세대출|전세자금|디딤돌|보금자리론|주택임대'),
    # 복지 – 소득별
    ('basic', 'bokji', r'기초생활보장|기초생활수급|생계급여|의료급여|교육급여|수급자'),
    ('nearpoor', 'bokji', r'차상위'),
    ('workincentive', 'bokji', r'근로장려금|근로･자녀장려금'),
    ('childincentive', 'bokji', r'자녀장려금'),
    # 복지 – 세대별
    ('senior', 'bokji', r'기초연금|노인|어르신|노후|장기요양|치매|독거노인|경로당|노령'),
    ('birth', 'bokji', r'출산|임신|첫만남|부모급여|산모|난임|태아'),
    ('parenting', 'bokji', r'육아|보육|아동수당|아이돌봄|어린이집|유치원|방과후|아동'),
    ('newlywed', 'bokji', r'신혼부부|결혼|예비부부'),
    ('youth', 'bokji', r'청년|대학생|청소년'),
    # 지원금 제도
    ('farm', 'subsidy', r'농어업인|농어촌|농업|농촌|어업|귀농|영농|축산|임업'),
    ('sme', 'subsidy', r'중소기업|중소벤처|기업마당|수출바우처|정책자금'),
    ('smallbiz', 'subsidy', r'소상공인|자영업|소기업|전통시장|상권'),
    ('livingfund', 'subsidy', r'생활안정자금|긴급복지|긴급생계|소액대부|햇살론|미소금융|채무조정|긴급지원'),
    # 생활·돌봄
    ('job', 'life', r'국민취업지원|내일배움카드|실업급여|조기재취업|고용장려금|일자리|직업훈련|취업|창업지원|일경험|인턴'),
    ('medical', 'life', r'의료비|재난적의료|본인부담|건강검진|산정특례|의료급여|투석|희귀질환|암환자|응급'),
    ('utility', 'life', r'에너지바우처|전기요금|통신요금|감면|K-패스|문화누리|평생교육바우처|교통비|요금감면|난방'),
    ('family', 'life', r'한부모|다자녀|장애인|가족|돌봄|보호종료|위기가족|조손'),
    ('edu', 'life', r'국가장학금|학자금|장학|교육비|교육급여|등록금|학습'),
    ('veteran', 'life', r'보훈|국가유공자|제대군인|참전|독립유공|전몰|군인'),
    ('green', 'life', r'전기차|무공해차|친환경|탄소중립|재활용|태양광|신재생|에너지효율'),
]

LIFECYCLE = [
    ('영유아', r'영유아|신생아|0세|만 0|어린이집|보육료|아동수당'),
    ('아동·청소년', r'아동|청소년|초등|중학|고등|학생'),
    ('청년', r'청년|대학생|만 19|만 34|만 39'),
    ('신혼부부', r'신혼|결혼'),
    ('중장년', r'중장년|만 40|만 50'),
    ('노인', r'노인|어르신|65세|기초연금|노후'),
]


def clean_lines(body):
    out = []
    for line in body.split('\n'):
        s = line.strip()
        if not s:
            continue
        if any(p.match(s) for p in HEADER_PAT):
            continue
        out.append(s)
    return out


def split_sections(body):
    """Ⅰ대상 / Ⅰ내용 / Ⅰ방법 / Ⅰ문의 + 알려드립니다·자주 하는 질문 분리"""
    text = body
    def cut(start_kw, end_kws):
        i = text.find(start_kw)
        if i < 0:
            return ''
        j = len(text)
        for e in end_kws:
            k = text.find(e, i + len(start_kw))
            if k >= 0:
                j = min(j, k)
        return text[i + len(start_kw):j].strip()

    target = cut('Ⅰ대상', ['Ⅰ내용', 'Ⅰ방법', 'Ⅰ문의', '알려드립니다'])
    content = cut('Ⅰ내용', ['Ⅰ방법', 'Ⅰ문의', '알려드립니다'])
    method = cut('Ⅰ방법', ['Ⅰ문의', '알려드립니다'])
    contact = cut('Ⅰ문의', ['알려드립니다', '자주 하는', '✔'])
    notice = cut('알려드립니다', ['자주 하는', '✔'])
    faq = ''
    k = text.find('자주 하는')
    if k >= 0:
        faq = text[k:]
        faq = faq.split('✔2026년')[0].strip()
    return target, content, method, contact, notice, faq


def tidy(s):
    s = re.sub(r'[ \t]+', ' ', s)
    s = re.sub(r'\n{2,}', '\n', s)
    s = re.sub(r'^\s*[∙·]\s*', '• ', s, flags=re.M)
    return s.strip()


# ------------------------------------------------- PDF 표 복원
# 안내책자의 표는 PDF 텍스트 추출 시 칸 순서가 뒤섞여 '구분 / 선정기준액 / 단독가구 …'처럼
# 한 단어씩 세로로 늘어선다. 표 영역의 칸 좌표를 읽어 실제 표 구조(행·열·병합)로 되돌리고,
# 본문에는 [[표]]…[[/표]] 블록으로 넣는다. 화면(app.js)이 이 블록을 <table>로 그린다.
SECTION_WORDS = {'Ⅰ', 'Ⅱ', 'Ⅰ대상', 'Ⅰ내용', 'Ⅰ방법', 'Ⅰ문의', '알려드립니다', '자주 하는 질문', '✔'}


def norm_line(s):
    s = str(s or '').replace('\uf077', '').replace('\xa0', ' ').replace('\u200b', '')
    return re.sub(r'[ \t]+', ' ', s).strip()


def cell_text(cell):
    lines = [norm_line(x) for x in str(cell.get('text', '')).split('\n')]
    lines = [x for x in lines if x]
    return ' '.join(lines)


def table_grid(table):
    """칸 좌표로 행/열 경계를 만들어 병합(rowspan·colspan)을 계산한다."""
    cells = [c for c in table['cells'] if c]
    if not cells:
        return None
    xs = sorted({round(c['bbox'][0], 1) for c in cells} | {round(c['bbox'][2], 1) for c in cells})
    ys = sorted({round(c['bbox'][1], 1) for c in cells} | {round(c['bbox'][3], 1) for c in cells})
    if len(xs) < 2 or len(ys) < 2:
        return None
    col_of = {x: i for i, x in enumerate(xs)}
    row_of = {y: i for i, y in enumerate(ys)}
    rows = len(ys) - 1
    cols = len(xs) - 1
    if rows < 1 or cols < 1 or rows * cols > 80:
        return None
    grid = [[None] * cols for _ in range(rows)]
    for c in cells:
        text = cell_text(c)
        if not text or text in SECTION_WORDS:
            continue
        x0, y0, x1, y1 = [round(v, 1) for v in c['bbox']]
        r = row_of.get(y0)
        col = col_of.get(x0)
        if r is None or col is None:
            continue
        r2 = row_of.get(y1, r + 1)
        c2 = col_of.get(x1, col + 1)
        grid[r][col] = {'t': text, 'rs': max(1, r2 - r), 'cs': max(1, c2 - col)}
    if not any(any(row) for row in grid):
        return None
    return grid


def simplify_grid(grid):
    """빈 열·빈 행을 덜어내고 병합 칸 수를 다시 계산한다."""
    if not grid:
        return grid
    rows, cols = len(grid), len(grid[0])
    keep = [c for c in range(cols) if any(grid[r][c] for r in range(rows))]
    if not keep:
        return grid
    keep_index = {c: i for i, c in enumerate(keep)}
    keep_set = set(keep)
    out = [[None] * len(keep) for _ in range(rows)]
    for r, row in enumerate(grid):
        for c, cell in enumerate(row):
            if not cell:
                continue
            spanned = [k for k in range(c, min(cols, c + cell['cs'])) if k in keep_set]
            if not spanned:
                continue
            out[r][keep_index[c]] = {**cell, 'cs': len(spanned)}
    # 아래쪽 빈 행 정리
    while out and not any(out[-1]):
        out.pop()
    # 병합 칸이 겹쳐 같은 행이 두 번 나오는 경우를 정리
    dedup = []
    for row in out:
        sig = tuple((c['t'] if c else '') for c in row)
        if dedup and sig == tuple((c['t'] if c else '') for c in dedup[-1]):
            continue
        dedup.append(row)
    return dedup


def header_rows(grid):
    """표 첫머리의 머리글 행 수를 센다(숫자·금액이 없는 짧은 칸으로만 이루어진 앞쪽 행)."""
    n = 0
    for row in grid:
        vals = [c['t'] for c in row if c]
        if not vals:
            break
        if all(len(v) <= 22 and not re.search(r'\d[\d,.]*\s*원', v) and not re.search(r'\d', v) for v in vals):
            n += 1
            if n >= 3:
                break
        else:
            break
    return n


def fill_trailing_cell(grid, value):
    """표 아래로 밀려 나온 마지막 칸 값을 마지막 행의 오른쪽 빈 칸에 넣는다."""
    if not grid or not value:
        return False
    last = len(grid) - 1
    row = grid[last]
    empties = [i for i, c in enumerate(row) if c is None]
    if not empties:
        return False
    col = empties[-1]
    # 위 행의 병합(rowspan)에 이미 덮인 자리는 건드리지 않는다.
    for r in range(last):
        for c_idx, cell in enumerate(grid[r]):
            if cell and c_idx <= col < c_idx + cell['cs'] and r + cell['rs'] > last:
                return False
    row[col] = {'t': value, 'rs': 1, 'cs': 1}
    return True


def serialize_table(table, tail=''):
    grid = simplify_grid(table_grid(table))
    if not grid:
        return None
    if tail:
        fill_trailing_cell(grid, tail)
    head = header_rows(grid)
    payload = {'rows': grid, 'head': head}
    return '[[표]]' + json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + '[[/표]]'


def table_cell_lines(table):
    out = []
    for c in table['cells']:
        if not c:
            continue
        text = cell_text(c)
        if not text or text in SECTION_WORDS:
            continue
        out.append(text)
    return out


def find_table_region(lines, cells):
    """본문 줄들 안에서 표 칸 문구가 모두 들어 있는 가장 짧은 구간을 찾는다.

    PDF 표에서는 칸 안의 글자가 줄로 갈라져 추출되기도 하므로(‘소득하위’ + ‘70%’),
    공백을 지운 문자열로 비교한다.
    """
    comp = [re.sub(r'\s+', '', c) for c in cells]
    comp = [c for c in comp if len(c) >= 2]
    if len(comp) < 2:
        return None
    need_total = sum(len(c) for c in comp)
    need_count = len(comp)
    comp_lines = [re.sub(r'\s+', '', line) for line in lines]
    max_span = need_count * 4 + 10

    def is_covered(c, acc):
        """긴 칸 문장이 다른 열 글자에 끊겨도 8자 덩어리들이 대부분 들어 있으면 같은 칸으로 본다."""
        if len(c) < 20:
            return False
        chunks = [c[k:k + 8] for k in range(0, len(c), 8)]
        hit = sum(len(ch) for ch in chunks if ch in acc)
        return hit >= len(c) * 0.75

    def matched(c, acc):
        return c in acc or is_covered(c, acc)

    def scan(min_hits, need_last=True):
        best = None
        for i in range(len(lines)):
            # 절 제목(Ⅰ대상·Ⅰ내용…)에서 시작하면 그 제목까지 표에 삼켜진다.
            if re.match(r'^Ⅰ(대상|내용|방법|문의)', lines[i]):
                continue
            acc = ''
            for j in range(i, min(len(lines), i + max_span)):
                acc += comp_lines[j]
                hits = sum(1 for c in comp if matched(c, acc))
                ends_ok = matched(comp[-1], acc) if need_last else True
                if hits >= min_hits and matched(comp[0], acc) and ends_ok and len(acc) >= need_total * 0.6:
                    span = j - i + 1
                    if best is None or span < best[1] - best[0]:
                        best = (i, j + 1)
                    break
        return best

    # 먼저 모든 칸이 들어 있는 구간을 찾고, 여러 단으로 섞여 나오는 표만 기준을 낮춘다.
    for ratio, need_last in ((1.0, True), (0.85, True), (0.7, False), (0.6, False)):
        found = scan(max(1, int(need_count * ratio)), need_last)
        if found:
            return found
    return None


def restore_tables(body, page):
    """본문에서 표 영역을 찾아 표 블록으로 바꾼다. 표를 못 찾으면 원문을 그대로 둔다."""
    tables = TABLES_CACHE.get(str(page)) or []
    if not tables:
        return body, 0
    restored = 0
    for table in tables:
        lines = body.split('\n')
        region = find_table_region([norm_line(x) for x in lines], table_cell_lines(table))
        if not region:
            continue
        start, end = region
        if any(re.match(r'^Ⅰ(대상|내용|방법|문의)', lines[k]) for k in range(start, end)):
            continue
        tail = ''
        if end < len(lines) and re.match(r'^\d[\d,.]*\s*(만\s*)?원|^\d[\d,.]*\s*(회|개월|일|%|시간)', norm_line(lines[end])):
            tail = norm_line(lines[end])
        block = serialize_table(table, tail)
        if not block:
            continue
        if tail:
            end += 1
        # 표 바로 앞의 짧은 머리글(‘대상’, ‘구분’ 등)은 표 머리글과 겹치면 지운다.
        if start > 0:
            prev = norm_line(lines[start - 1])
            cells = set(table_cell_lines(table))
            if 0 < len(prev) <= 6 and prev in cells and not prev.startswith('Ⅰ'):
                start -= 1
        body = '\n'.join(lines[:start] + [block] + lines[end:])
        restored += 1
    return body, restored


def load_json_cache(path, default):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return default


TABLES_CACHE = load_json_cache(TABLES, {})
CHAPTERS_CACHE = load_json_cache(CHAPTERS, {})


def chapter_for(page):
    name = CHAPTERS_CACHE.get(str(page), '')
    if name == '2026년 신규 복지서비스':
        return ''
    return name


def pick_org(title, text, chapter):
    if title in ORG_OVERRIDE:
        return ORG_OVERRIDE[title]
    """문의처 → 신청방법 순으로 기관 이름을 찾는다. 제목만으로 기관을 단정하지 않는다."""
    for org, keys in INSTITUTIONS:
        for k in keys:
            if k in text:
                return org
    return ''


def pick_channel(method, contact):
    blob = method + '\n' + contact
    for label, keys, url in CHANNELS:
        for k in keys:
            if k in blob:
                return label, url
    return '복지로(www.bokjiro.go.kr)', 'https://www.bokjiro.go.kr'


BODY_TAGS = {'youth', 'senior', 'parenting', 'birth', 'basic', 'nearpoor'}


def pick_tags(title, text, chapter):
    """제목에서 먼저 찾고(정확도 높음), 없을 때만 본문에서 대상을 보강한다."""
    tags, majors = [], []
    for tag, major, pat in TAG_RULES:
        if re.search(pat, title):
            if tag not in tags:
                tags.append(tag)
            if major not in majors:
                majors.append(major)
    for tag, major, pat in TAG_RULES:
        if tag in tags or tag not in BODY_TAGS:
            continue
        if re.search(pat, text):
            tags.append(tag)
            if major not in majors:
                majors.append(major)
    if not tags:
        majors = ['life']
        tags = ['family']
    if not majors:
        majors = ['bokji']
    return majors, tags[:4]


def lifecycle(title, text):
    blob = title + '\n' + text
    return [name for name, pat in LIFECYCLE if re.search(pat, blob)][:4]


def main():
    raw = json.load(open(RAW, encoding='utf-8'))
    by_title = {}
    table_total = 0
    for e in raw:
        title = re.sub(r'\s+', ' ', e['title']).strip()
        lines = clean_lines(e['body'])
        body = tidy('\n'.join(lines))
        body, n_tables = restore_tables(body, e['page'])
        table_total += n_tables
        # 장 이름: 페이지별 장 표기(chapters.json)를 쓴다.
        chapter = chapter_for(e['page']) or by_title.get('_last_chapter', '')
        by_title['_last_chapter'] = chapter
        target, content, method, contact, notice, faq = split_sections(body)
        if not content and not target:
            continue
        if len(target) + len(content) < 120:
            continue
        majors, tags = pick_tags(title, body, chapter)
        org = pick_org(title, contact, chapter) or pick_org(title, method, chapter)
        if not org:
            # 문의처에 기관명이 없을 때만 분야로 주관기관을 정한다.
            if 'veteran' in tags:
                org = '국가보훈부'
            elif 'farm' in tags:
                org = '농림축산식품부'
            elif 'housing' in majors:
                org = '국토교통부'
            elif 'job' in tags and 'edu' not in tags:
                org = '고용노동부'
            elif 'edu' in tags and ('장학' in title or '학자금' in title):
                org = '교육부'
            else:
                org = '보건복지부'
        chan_label, chan_url = pick_channel(method, contact)
        item = {
            'id': 'gd-%03d' % len(by_title),
            'source': 'guide',
            'title': title,
            'org': org,
            'chapter': chapter,
            'page': e['page'],
            'majors': majors,
            'tags': tags,
            'lifecycle': lifecycle(title, body),
            'target': tidy(target),
            'benefit': tidy(content),
            'method': tidy(method),
            'contact': tidy(contact),
            'notice': tidy(notice)[:1200],
            'faq': tidy(faq)[:900],
            'applyLabel': chan_label,
            'applyUrl': chan_url,
            'region': '전국',
        }
        key = item['title']
        if key in by_title and isinstance(by_title[key], dict):
            # 같은 제도가 두 번 나오면 본문이 긴 쪽을 남긴다
            if len(item['benefit']) <= len(by_title[key]['benefit']):
                continue
        by_title[key] = item
    items = [v for k, v in by_title.items() if isinstance(v, dict)]
    for i, it in enumerate(items):
        it['id'] = 'gd-%03d' % (i + 1)
    json.dump({'count': len(items), 'items': items}, open(OUT, 'w', encoding='utf-8'),
              ensure_ascii=False, indent=1)
    print('guide items:', len(items))
    print('restored tables:', table_total)
    print('chapters:', Counter(i['chapter'] for i in items).most_common())
    print('tags:', Counter(t for i in items for t in i['tags']).most_common())


if __name__ == '__main__':
    main()
