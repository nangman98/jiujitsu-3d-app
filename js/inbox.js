// Where the public app sends corrections. The key is Web3Forms' public form key: it can only send mail to the address it was made for,
// so it may stand in a public file. The address itself must never be written here. Without a key nothing is sent and notes stay on the device.
export const INBOX_KEY = '0dc5a065-5599-41d0-862a-115830bfac4f';

// Resolves when the mail service has taken the correction, throws otherwise.
export async function sendCorrection(key, m, version) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15000);
  try {
    const r = await fetch('https://api.web3forms.com/submit', {
      method: 'POST', signal: stop.signal, headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        access_key: key, subject: `[OSS 첨삭] ${m.name} (${m.kind})`, from_name: 'OSS 주짓수 3D',
        '기술': `${m.name} (${m.tech})`, '포인트': m.point ? `${m.point}. ${m.title || ''}` : '없음', '복장': m.wear || '', '종류': m.kind,
        '적은 사람': m.who || '이름 없음', '내용': m.text, '적은 때': m.at, '앱 버전': version || '',
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.success) throw new Error('refused ' + r.status);
  } finally { clearTimeout(timer); }
}
