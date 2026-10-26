# vulnshop

사내 주문 관리 서버의 작은 원형입니다. Node.js 22 내장 모듈만 씁니다.

- `node src/main.mjs`로 띄웁니다(`PORT`, 기본 3000). 사용자는 앞단 사내 인증 프록시가 넣는 `x-user` 헤더로 압니다.
- 경로: `GET /files?name=`, `GET /version?ref=`, `GET /orders?sort=`, `DELETE /orders/<id>`, `POST /orders/<id>/pay`, `GET /hello?name=`
- 시험: `npm test`
