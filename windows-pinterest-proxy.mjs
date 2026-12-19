import { execFile } from 'node:child_process';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { InputError, maxImageBytes } from './store.mjs';

const run = promisify(execFile);
const metadataLimit = 1024 * 1024;
const canonicalPin = /^https:\/\/www\.pinterest\.com\/pin\/\d+\/$/;

// Only these public resources may use the system proxy's name resolution.
// Other hosts use the existing remote-image downloader and its pinned public IP.
export function pinterestProxyLimit(url) {
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return 0;
  if (url.hostname === 'i.pinimg.com' &&
      /^\/(?:originals|\d+x(?:\d+)?(?:_[a-z0-9]+)?)\/(?:[a-f\d]{2}\/){3}[a-f\d]+(?:[-_][\w-]+)?\.(?:jpe?g|png|webp|avif|gif)$/i.test(url.pathname))
    return maxImageBytes;
  if (url.hostname === 'www.pinterest.com' && url.pathname === '/oembed.json' &&
      [...url.searchParams.keys()].join() === 'url' && canonicalPin.test(url.searchParams.get('url')))
    return metadataLimit;
  if (url.search) return 0;
  if (canonicalPin.test(url.href) ||
      (url.hostname === 'pin.it' && /^\/[a-z\d]+\/?$/i.test(url.pathname)) ||
      (url.hostname === 'api.pinterest.com' && /^\/url_shortener\/[a-z\d]+\/redirect\/$/i.test(url.pathname)))
    return metadataLimit;
  return 0;
}

// Windows PowerShell uses the same per-user proxy configuration as the browser.
// Make exactly one request, so the caller validates each redirect before following it.
const script = `
$ErrorActionPreference = 'Stop'
$uri = [uri]$env:MDB_PIN_REQUEST_URL
$limit = [int]$env:MDB_PIN_RESPONSE_LIMIT
$systemProxy = [Net.WebRequest]::GetSystemWebProxy()
if ($systemProxy.IsBypassed($uri)) { exit 3 }
$endpoint = $systemProxy.GetProxy($uri)
if ($null -eq $endpoint -or $endpoint -eq $uri -or $endpoint.Scheme -notin 'http','https') { exit 3 }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$request = [Net.HttpWebRequest]::Create($uri)
$request.Proxy = [Net.WebProxy]::new($endpoint)
$request.AllowAutoRedirect = $false
$request.Timeout = 12000
$request.ReadWriteTimeout = 12000
$request.AutomaticDecompression = [Net.DecompressionMethods]'GZip,Deflate'
$response = $null
try {
  try { $response = $request.GetResponse() } catch [Net.WebException] {
    if ($null -eq $_.Exception.Response) { throw }
    $response = $_.Exception.Response
  }
  $status = [int]$response.StatusCode
  if ($status -ge 200 -and $status -lt 300 -and $response.ContentLength -gt $limit) { exit 4 }
  $headers = @{ status = $status; type = $response.ContentType; location = $response.Headers['Location'] }
  $wire = [Console]::OpenStandardOutput()
  $headerBytes = [Text.Encoding]::UTF8.GetBytes(($headers | ConvertTo-Json -Compress) + [char]10)
  $wire.Write($headerBytes, 0, $headerBytes.Length)
  if ($status -ge 200 -and $status -lt 300) {
    $body = $response.GetResponseStream()
    $buffer = [byte[]]::new(65536)
    $total = 0
    while (($n = $body.Read($buffer, 0, $buffer.Length)) -gt 0) {
      $total += $n
      if ($total -gt $limit) { exit 4 }
      $wire.Write($buffer, 0, $n)
    }
  }
} finally {
  if ($null -ne $response) { $response.Close() }
}
`;
const encodedScript = Buffer.from(script, 'utf16le').toString('base64');

export async function openPinterestViaSystemProxy(url, signal) {
  const limit = pinterestProxyLimit(url);
  if (process.platform !== 'win32' || !limit) return null;
  let stdout;
  try {
    ({ stdout } = await run('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-EncodedCommand', encodedScript,
    ], {
      windowsHide: true, encoding: 'buffer', signal, maxBuffer: limit + 16384,
      env: { ...process.env, MDB_PIN_REQUEST_URL: url.href, MDB_PIN_RESPONSE_LIMIT: String(limit) },
    }));
  } catch (error) {
    if (error.code === 3) return null;
    if (error.code === 4 || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
      throw new InputError(limit === maxImageBytes ? '图片超过 32 MB' : 'Pinterest 返回的页面过大。', 413);
    throw error;
  }
  const end = stdout.indexOf(10);
  if (end < 0 || end >= 16384) throw new Error('无效的 Pinterest 响应');
  const { status, type, location } = JSON.parse(stdout.toString('utf8', 0, end));
  const response = Readable.from([stdout.subarray(end + 1)]);
  response.statusCode = status;
  response.headers = { 'content-type': type, location };
  return response;
}
