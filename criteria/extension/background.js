// 도구 모음 아이콘을 누르면 옆 패널(검사 급여기준 검색)이 열림
chrome.runtime.onInstalled.addListener(() => { chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {}); });
