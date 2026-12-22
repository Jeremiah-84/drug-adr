"""심평원 원문 읽기 시험.  실행: python3 pipeline/test_hira_parse.py"""
import datetime
import hira_criteria as H

page = lambda b: f'<div><span>조회수</span>12</div><div class="view">{b}<br /></div>'
t, _ = H.parse_detail(page("T-score가 ？2.5 초과 ？2.0 이하(-2.5<T-score≤-2.0)에 해당될 경우 1년 추가투여<br/>다. 다음 줄"))
assert t == "T-score가 -2.5 초과 -2.0 이하(-2.5<T-score≤-2.0)에 해당될 경우 1년 추가투여\n다. 다음 줄", t
t, _ = H.parse_detail(page("BMI < 18.5, <b>굵게</b> 1.<Long-term efficacy and safety> <F-18 FP-CIT 촬영>"))
assert t == "BMI < 18.5, 굵게 1.<Long-term efficacy and safety> <F-18 FP-CIT 촬영>", t
t, _ = H.parse_detail(page("？심사지침？에 따름"))
assert t == "「심사지침」에 따름", t
T = datetime.date(2026, 12, 22)
assert H.needs_refresh({"d": "2026-10-01", "x": "가"}, T) and H.needs_refresh({"d": "2026-02-01", "x": "가. <현행과 같음>"}, T)
assert not H.needs_refresh({"d": "2026-02-01", "x": "가"}, T) and not H.needs_refresh({"d": "", "x": ""}, T)
print("통과")
