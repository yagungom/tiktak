// 유료 게임 문지기: 이 게임은 「아빠표 게임」 앱(포털)에서 산 사람만 할 수 있음.
// 포털(appagames)이 통행증을 확인한 뒤 비밀 머리글 x-appagames-gate 를 붙여서 가져감.
// 머리글이 없으면(웹 주소로 바로 들어오면) 포털로 보내서 "앱에서 할 수 있어요" 창을 보여 줌.
// 환경 변수: GATE_KEY (appagames 프로젝트와 같은 값). 비어 있으면 모두 막음
export const config = { runtime: 'nodejs' };

const PORTAL = 'https://appagames.vercel.app/?locked=tiktak';

export default function middleware(request) {
  const key = process.env.GATE_KEY;
  if (key && request.headers.get('x-appagames-gate') === key) {
    return; // 아무것도 돌려주지 않으면 그대로 통과
  }
  const html = (request.headers.get('accept') || '').includes('text/html');
  if (html) return Response.redirect(PORTAL, 302);
  return new Response('Locked', { status: 403, headers: { 'cache-control': 'no-store' } });
}
