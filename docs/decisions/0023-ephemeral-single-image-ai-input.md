# ADR 0023: AI 사진 입력은 질문당 1장·일회성 비저장으로 시작한다

> 상태: Accepted
> 결정일: 2026-09-08

## 배경

가족 beta에서 사진을 함께 질문할 필요가 생겼다. 원본을 Supabase Storage, IndexedDB 또는 AI 대화에 보관하면 보존·삭제·백업 범위가 커지고, 기존 텍스트 전용 요청 상한을 전역으로 높이면 다른 AI mutation의 공격 표면도 불필요하게 넓어진다.

## 결정

1. 한 turn에 사용자가 명시적으로 선택한 사진 1장만 허용하며 질문 문구도 반드시 함께 입력한다.
2. browser는 선택한 이미지를 긴 변 최대 2,048px, 최대 3MB JPEG로 다시 인코딩해 EXIF·위치정보와 원본 파일명을 제거한다. server는 MIME 표기 대신 실제 JPEG byte, 크기와 해상도를 다시 검사한다.
3. 사진 원본과 변환본은 Supabase, IndexedDB, Cache Storage, backup, 대화 message와 application log에 저장하지 않는다. 요청과 provider 호출이 끝나면 폐기하며 후속 질문에서 필요하면 다시 첨부한다.
4. 기존 AI mutation의 8KB 상한은 유지한다. 새 turn route만 최대 4.1MB JSON body를 허용하고 다른 endpoint의 상한을 올리지 않는다.
5. Luna fact planner에는 사진을 보내지 않는다. 사진은 사용자의 text 질문과 server가 만든 고정 fact bundle과 함께 Terra 최종 답변 요청 한 번에만 전달하며 Responses API `store:false`를 유지한다.
6. 사진 속 지시문은 신뢰하지 않는다. 사람 식별·감정 단정·진단·처방·시급성 판단·정상 또는 비응급 단정·전문 의료영상 판독을 금지한다. 사진의 숫자는 evidence 계약과 혼동하지 않도록 초기 버전에서 전사하지 않고 사용자가 text로 입력하게 한다.
7. 전송 범위가 실질적으로 바뀌므로 부모별 동의 version을 `family-beta-v3`로 올린다. 사진을 쓰지 않는 사용자도 현재 AI 데이터 처리 범위를 다시 확인해야 한다.

## 결과

- 사진은 현재 turn의 user-provided context일 뿐 아이 기록 fact나 장기 기억이 아니다.
- 대화 이력에는 원본이나 재사용 가능한 참조를 남기지 않는다.
- 이미지 실패는 해당 AI turn만 실패시키며 기록·동기화·백업과 자동 retry를 유발하지 않는다.
- 여러 장, 원본 보관, OCR, 대화 이력 재사용은 실제 필요와 별도 보존·삭제 설계가 생길 때 다시 결정한다.

## 참고

- [OpenAI Images and vision](https://developers.openai.com/api/docs/guides/images-vision)
- [OpenAI API data controls](https://developers.openai.com/api/docs/guides/your-data)
