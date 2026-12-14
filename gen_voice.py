# -*- coding: utf-8 -*-
"""
gen_voice.py —— 生成游戏内重庆话语音包

用法（PowerShell）：
    $env:TENCENT_SECRET_ID='你的SecretId'
    $env:TENCENT_SECRET_KEY='你的SecretKey'
    python gen_voice.py                  # 全量生成；已存在的自动跳过（不重复计费）
    python gen_voice.py --force          # 强制全部重来（会重新计费）
    python gen_voice.py portal oil       # 只重做指定几条
    python gen_voice.py --engine edge    # 退回 edge-tts（普通话底子 + 同音改字）

关于计费与缓存（重要）：
    每条台词只调用一次接口。生成成功的文件会留下 audio/.voice_stamp.json，
    记录当时的引擎与音色；重跑时只要指纹一致、文件大于 1KB，就直接跳过不再请求。
    换了音色（比如从 edge 换到 tencent）指纹就不一致，此时会自动全部重来一遍——
    因为旧文件是另一个音色的，留着也没用。
    中途失败重跑是安全的：已生成的那几条会被跳过，不会重复扣字符。

产物：
    audio/v_<id>.mp3        单声道 24kHz / 32kbps，已剪掉首尾静音
    js/voice_data.js        语音清单（含字幕、时长、优先级、冷却），自动生成不要手改

三个引擎的取舍（重要）：
    tencent  腾讯云「智川」101040 —— 四川话，女声，精品音色。
             免费资源包 800 万字符 / 3 个月，够生成上万遍。注册只需实名认证，不绑卡。
    azure    zh-CN-sichuan-YunxiNeural —— 成都腔男声，音质最好，但要绑双币信用卡。
    edge     Edge TTS 普通话音色，靠同音改字近似，只在没有任何 key 时兜底。

关于注音列：
    川渝音色（tencent / azure）本身按西南官话的调值和音变发音，必须读正字；
    硬写成「老壳」「巴四」反而会被读成错字。所以这两个模式自动忽略第 4 列。
    只有 edge 模式才用同音改字。

关于角色音色：
    腾讯云和 Azure 的四川话音色都只有一个，所以主角和旁白共用同一个音色，
    靠语速与文案口吻区分：主角短促、语速 1.12；旁白慢下来 0.96、句子更完整。

真人录音：
    手机录 22.05kHz 以上单声道，命名 v_<id>.mp3 放进 audio/ 覆盖同名文件即可，
    代码一行都不用改（voice_data.js 里的 dur 只是预估值，播放不依赖它）。
    若时长差得多，重跑：python gen_voice.py --manifest
"""

import base64
import hashlib
import hmac
import json
import math
import os
import struct
import subprocess
import sys
import time
import urllib.request
import uuid
import wave

ROOT = os.path.dirname(os.path.abspath(__file__))
AUDIO = os.path.join(ROOT, 'audio')
STAMP = os.path.join(AUDIO, '.voice_stamp.json')
PY = sys.executable
FORCE = '--force' in sys.argv

# —— 腾讯云 ——
TC_ID = os.environ.get('TENCENT_SECRET_ID', '').strip()
TC_KEY = os.environ.get('TENCENT_SECRET_KEY', '').strip()
TC_REGION = os.environ.get('TENCENT_REGION', 'ap-guangzhou').strip()
TC_HOST = 'tts.tencentcloudapi.com'
TC_SERVICE = 'tts'
TC_ACTION = 'TextToVoice'
TC_VERSION = '2019-08-23'

# 音色对采样率的支持不一致，按优先级逐级降级；一旦试出可用的就固定下来，
# 后面的 30 多条不再重复试错（被拒的请求不计费，但多个往返也没必要）
TC_SR_ORDER = (24000, 16000, 8000)
TC_SR_SOFT_FAIL = ('InvalidParameterValue.SampleRate',)
TC_SR_OK = None

# —— Azure ——
AZURE_KEY = os.environ.get('AZURE_SPEECH_KEY', '').strip()
AZURE_REGION = os.environ.get('AZURE_SPEECH_REGION', '').strip()
AZURE_VOICE = 'zh-CN-sichuan-YunxiNeural'

# 角色 → (音色 ID, 语速倍数)。Speed 有效范围 0.6–1.5
VOICES_TENCENT = {
    'runner':   (101040, 1.12),   # 主角：赶路的人，语速快一点
    'narrator': (101040, 0.96),   # 旁白：慢下来，字要清楚
}

# edge-tts 用的普通话音色（无 key 时兜底）
VOICES_EDGE = {
    'runner':   ('zh-CN-YunxiNeural', '+14%', '-4Hz'),
    'narrator': ('zh-CN-XiaoyiNeural', '+8%', '-2Hz'),
}

# Azure 川渝音色只有一个，用速率与音高把两个角色拉开
VOICES_AZURE = {
    'runner':   ('+12%', '+0Hz'),    # 主角：赶路的人，语速偏快
    'narrator': ('+2%', '-6Hz'),     # 旁白：站边上看的人，慢、低、稳
}

# id, who, 字幕（画面气泡上显示的正字）, edge 模式注音（同音改字）, 优先级, 冷却秒
# 优先级 3 = 撞击/濒死/死亡这类必须听见的；1 = 可有可无的气氛话
LINES = [
    ('start',    'runner',   '烫起走！',
     '烫起走！', 2, 6),

    ('jump',     'runner',   '跳咯！',
     '跳咯！', 0, 7),

    ('slide',    'runner',   '低起脑壳！',
     '低起老壳！', 0, 7),

    ('chest',    'runner',   '巴适！',
     '巴四！', 1, 5),

    ('combo',    'runner',   '稳当得很嘛！',
     '稳当得很嘛！', 1, 6),

    ('burst',    'runner',   '爆炒起，莫挡我！',
     '爆炒起，莫挡我！', 2, 8),

    ('hit',      'runner',   '哎哟，扯拐了！',
     '哎哟，册拐了！', 3, 2.2),

    ('near',     'runner',   '烫到脚杆了，搞快点！',
     '烫到角杆了，搞快点！', 3, 11),

    ('revive',   'runner',   '我又来咯！',
     '我又来咯！', 2, 4),

    ('dead',     'runner',   '糟了，跑不脱了……',
     '糟了，跑不脱了……', 3, 4),

    ('best',     'runner',   '破纪录咯，雄起！',
     '破纪录咯，雄起！', 2, 6),

    ('boil',     'runner',   '贴到汤跑，才安逸！',
     '贴到汤跑，才安逸！', 1, 16),

    ('n_start',  'narrator', '锅烧开咯，妹儿，快跑噻！',
     '锅烧开咯，妹儿，快跑噻！', 1, 8),

    ('mile',     'narrator', '一千米咯，雄起！',
     '一千米咯，雄起！', 1, 5),

    ('quiz_ok',  'narrator', '要得！答对咯。',
     '要得！答对咯。', 2, 3),

    ('quiz_no',  'narrator', '哎呀，莫得事，接到跑。',
     '哎呀，莫得四，接到跑。', 2, 3),

    ('over_low', 'narrator', '这点路，还没得一碗小面长哦。',
     '这点路，还没得一碗小面长哦。', 2, 4),

    ('over_mid', 'narrator', '还可以嘛，有点妹儿的架势！',
     '还可以嘛，有点妹儿的架势！', 2, 4),

    ('over_high', 'narrator', '要得要得，高手在民间哦！',
     '要得要得，高手在民间哦！', 2, 4),

    ('land_hint', 'narrator', '走到哪儿，就要晓得哪儿的事。',
     '走到哪儿，就要晓得哪儿的事。', 1, 6),

    # —— 街与传送门 ——
    ('street',    'runner',   '换条街，接着跑！',
     '换条街，接到跑！', 1, 14),

    ('portal_short', 'runner', '抄个近道！',
     '抄个近道！', 2, 8),

    ('portal_street', 'runner', '穿过去，换条街！',
     '穿过去，换条街！', 2, 8),

    # —— 四种陷阱 ——
    ('oil',       'runner',   '打滑了，脚下莫得劲！',
     '打滑了，角下莫得劲！', 2, 5),

    ('nail',      'runner',   '扎到脚杆了！',
     '扎到角杆了！', 2, 5),

    ('hole',      'runner',   '踩空咯！',
     '踩空咯！', 2, 5),

    ('press',     'runner',   '遭锤了一哈，眼睛花！',
     '遭锤了一哈，眼睛花！', 3, 5),

    # —— 滑索 ——
    ('zip',       'runner',   '抓稳当，梭过去！',
     '抓稳当，梭过去！', 2, 6),

    # —— 里程碑与场面 ——
    ('chest5',    'narrator', '今天手气恁个好哦！',
     '今天手气恁个好哦！', 1, 12),

    ('duo_hit',   'narrator', '队友扯拐咯，汤追上来了！',
     '队友扯拐咯，汤追上来了！', 2, 10),

    ('km3',       'narrator', '三千米咯，还稳得起！',
     '三千米咯，还稳得起！', 1, 20),

    ('km5',       'narrator', '五千米咯，脚杆还硬不？',
     '五千米咯，角杆还硬不？', 1, 20),

    ('exit',      'narrator', '收工咯，明天再来耍！',
     '收工咯，明天再来耍！', 2, 4),
]

# —— 起跑倒计时的三声 ——
# 这三声不是台词，是节拍：TTS 念"三"有 150~250ms 的起播延迟，
# 而且每一条延迟都不一样，三下会越数越飘。所以直接合成三个音高递进的短音，
# 时长、音高、间隔全部确定，倒计时才是真的准。
BEEPS = [
    # id, 频率(Hz), 时长(秒), 字幕
    ('cd3', 660.0, 0.10, '三'),
    ('cd2', 760.0, 0.10, '二'),
    ('cd1', 880.0, 0.10, '一'),
]


def postprocess(raw, out):
    """剪首尾静音 + 压成 24kHz 单声道 32kbps。"""
    trim = ('silenceremove=start_periods=1:start_silence=0.06:start_threshold=-45dB,'
            'areverse,'
            'silenceremove=start_periods=1:start_silence=0.06:start_threshold=-45dB,'
            'areverse')
    subprocess.run([
        'ffmpeg', '-y', '-loglevel', 'error', '-i', raw,
        '-af', trim,
        '-ac', '1', '-ar', '24000', '-b:a', '32k',
        out,
    ], check=True)
    os.remove(raw)


def tts_edge(text, who, out):
    """edge-tts：普通话音色 + 同音改字近似。"""
    voice, rate, pitch = VOICES_EDGE[who]
    raw = out.replace('.mp3', '.raw.mp3')
    # 注意：这几个参数必须用 --key=value 形式，拆成两个 argv 会 exit 2
    subprocess.run([
        PY, '-m', 'edge_tts',
        '--voice=' + voice,
        '--rate=' + rate,
        '--pitch=' + pitch,
        '--text=' + text,
        '--write-media=' + raw,
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    postprocess(raw, out)


def _hmac(key, msg):
    return hmac.new(key, msg.encode('utf-8'), hashlib.sha256).digest()


def _tencent_call(text, voice_type, speed, sample_rate):
    """发一次 TextToVoice。成功返回 (音频 bytes, None, None)；
    业务错误返回 (None, code, message)，由调用方决定是否降级重试。"""
    payload = json.dumps({
        'Text': text,
        'SessionId': uuid.uuid4().hex,
        'VoiceType': voice_type,
        'ModelType': 1,
        'Speed': speed,
        'Volume': 0,
        'SampleRate': sample_rate,
        'Codec': 'mp3',
        'PrimaryLanguage': 1,
    }, ensure_ascii=False)

    ts = int(time.time())
    date = time.strftime('%Y-%m-%d', time.gmtime(ts))
    ctype = 'application/json; charset=utf-8'

    canonical_headers = 'content-type:%s\nhost:%s\n' % (ctype, TC_HOST)
    signed_headers = 'content-type;host'
    hashed_payload = hashlib.sha256(payload.encode('utf-8')).hexdigest()
    canonical_request = '\n'.join([
        'POST', '/', '', canonical_headers, signed_headers, hashed_payload,
    ])
    scope = '%s/%s/tc3_request' % (date, TC_SERVICE)
    string_to_sign = '\n'.join([
        'TC3-HMAC-SHA256', str(ts), scope,
        hashlib.sha256(canonical_request.encode('utf-8')).hexdigest(),
    ])

    k_date = _hmac(('TC3' + TC_KEY).encode('utf-8'), date)
    k_service = _hmac(k_date, TC_SERVICE)
    k_signing = _hmac(k_service, 'tc3_request')
    signature = hmac.new(k_signing, string_to_sign.encode('utf-8'),
                         hashlib.sha256).hexdigest()

    auth = ('TC3-HMAC-SHA256 Credential=%s/%s, SignedHeaders=%s, Signature=%s'
            % (TC_ID, scope, signed_headers, signature))

    req = urllib.request.Request(
        'https://' + TC_HOST, data=payload.encode('utf-8'), method='POST')
    req.add_header('Authorization', auth)
    req.add_header('Content-Type', ctype)
    req.add_header('Host', TC_HOST)
    req.add_header('X-TC-Action', TC_ACTION)
    req.add_header('X-TC-Timestamp', str(ts))
    req.add_header('X-TC-Version', TC_VERSION)
    req.add_header('X-TC-Region', TC_REGION)

    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            resp = json.loads(r.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        raise SystemExit('腾讯云 HTTP %s：%s' % (e.code,
                         e.read().decode('utf-8', 'ignore')[:300]))

    body = resp.get('Response', {})
    if 'Audio' in body:
        return base64.b64decode(body['Audio']), None, None
    err = body.get('Error', {})
    return None, err.get('Code'), err.get('Message')


def tts_tencent(text, who, out):
    """腾讯云 TTS（TC3-HMAC-SHA256 签名）：四川话音色 101040 智川。

    音色对采样率的支持不一致（智川就不吃 24k），所以按 24k→16k→8k 逐级降级，
    被拒的那次不计费，只是多一个往返。
    """
    voice_type, speed = VOICES_TENCENT[who]
    global TC_SR_OK
    order = (TC_SR_OK,) if TC_SR_OK else TC_SR_ORDER
    data = None
    for sr in order:
        audio, code, msg = _tencent_call(text, voice_type, speed, sr)
        if audio:
            data = audio
            TC_SR_OK = sr
            break
        if code in TC_SR_SOFT_FAIL:
            continue
        raise SystemExit('腾讯云返回错误：%s / %s\n（AuthFailure=密钥错或无 '
                         'tts:TextToVoice 权限；InvalidParameterValue.VoiceType='
                         '音色 ID 不可用；FailedOperation.NoFreeAmount=免费包'
                         '未领取或用尽）' % (code, msg))
    if not data:
        raise SystemExit('腾讯云：%d/%d/%d 三种采样率都被拒，音色 %s 不可用'
                         % (TC_SR_ORDER + (voice_type,)))

    raw = out.replace('.mp3', '.raw.mp3')
    with open(raw, 'wb') as f:
        f.write(data)
    postprocess(raw, out)


def tts_azure(text, who, out):
    """Azure 语音服务：zh-CN-sichuan-YunxiNeural，西南官话男声。"""
    rate, pitch = VOICES_AZURE[who]
    raw = out.replace('.mp3', '.raw.mp3')
    # SSML 里 & < > 必须转义，否则整条请求被拒
    esc = (text.replace('&', '&amp;')
               .replace('<', '&lt;')
               .replace('>', '&gt;'))
    body = (
        "<speak version='1.0' xml:lang='zh-CN'>"
        "<voice name='%s'>"
        "<prosody rate='%s' pitch='%s'>%s</prosody>"
        "</voice></speak>" % (AZURE_VOICE, rate, pitch, esc)
    ).encode('utf-8')

    url = 'https://%s.tts.speech.microsoft.com/cognitiveservices/v1' % AZURE_REGION
    req = urllib.request.Request(url, data=body, method='POST')
    req.add_header('Ocp-Apim-Subscription-Key', AZURE_KEY)
    req.add_header('Content-Type', 'application/ssml+xml')
    req.add_header('X-Microsoft-OutputFormat', 'audio-24khz-48kbitrate-mono-mp3')
    req.add_header('User-Agent', 'tangqizou-voicegen')

    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read()
    except urllib.error.HTTPError as e:
        msg = e.read().decode('utf-8', 'ignore')[:300]
        raise SystemExit('Azure 拒绝请求 %s：%s\n（401=密钥错，404=区域错，'
                         '403=配额用尽或未订阅）' % (e.code, msg))

    if not data:
        raise SystemExit('Azure 返回空音频：' + text)

    with open(raw, 'wb') as f:
        f.write(data)
    postprocess(raw, out)


def make_beep(path, freq, dur):
    """合成一声干净的短音：正弦 + 5ms 起振 / 30ms 收尾，避免爆音。"""
    sr = 24000
    n = int(sr * dur)
    buf = bytearray()
    for i in range(n):
        t = i / float(sr)
        env = min(1.0, t / 0.005) * min(1.0, (dur - t) / 0.03)
        v = int(11000 * env * math.sin(2 * math.pi * freq * t))
        buf += struct.pack('<h', v)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(bytes(buf))


def probe_dur(path):
    """ffprobe 取时长（秒，保留两位）。"""
    r = subprocess.run([
        'ffprobe', '-v', 'error', '-show_entries', 'format=duration',
        '-of', 'default=nw=1:nk=1', path,
    ], capture_output=True, text=True)
    try:
        return round(float(r.stdout.strip()), 2)
    except ValueError:
        return 1.2


def js_str(s):
    return "'" + s.replace('\\', '\\\\').replace("'", "\\'") + "'"


def write_manifest(rows, beeps):
    lines = [
        '/* 语音清单 —— 由 gen_voice.py 自动生成，不要手改。',
        ' * 重新生成：python gen_voice.py',
        ' * text 是画面上的字幕；音频在 audio/v_<id>.mp3（台词）或 .wav（倒计时节拍） */',
        'var VOICE = [',
    ]
    for (i, who, text, say, prio, cd) in rows:
        name = 'v_%s.mp3' % i
        dur = probe_dur(os.path.join(AUDIO, name))
        lines.append(
            '  { id:%s, who:%s, text:%s, src:%s, dur:%.2f, prio:%d, cd:%.2f },'
            % (js_str(i), js_str(who), js_str(text), js_str('audio/' + name), dur, prio, cd)
        )
    for (i, freq, dur, text) in beeps:
        lines.append(
            '  { id:%s, who:%s, text:%s, src:%s, dur:%.2f, prio:%d, cd:%.2f },'
            % (js_str(i), js_str('narrator'), js_str(text),
               js_str('audio/v_%s.wav' % i), dur + 0.05, 3, 0.2)
        )
    lines += [
        '];',
        '',
        'module.exports = { VOICE: VOICE };',
        '',
    ]
    out = os.path.join(ROOT, 'js', 'voice_data.js')
    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(lines))
    print('write', out)


def pick_engine(argv):
    for a in argv:
        if a.startswith('--engine='):
            return a.split('=', 1)[1].strip().lower()
    if TC_ID and TC_KEY:
        return 'tencent'
    if AZURE_KEY and AZURE_REGION:
        return 'azure'
    return 'edge'


def voice_sig(engine):
    """当前引擎实际用的音色配置。音色一变，本地旧文件就作废。"""
    if engine == 'tencent':
        return 'tencent:' + ';'.join(
            '%d@%s' % (v[0], v[1]) for v in VOICES_TENCENT.values())
    if engine == 'azure':
        return 'azure:' + AZURE_VOICE
    return 'edge:' + ';'.join('%s@%s@%s' % v for v in VOICES_EDGE.values())


def load_stamp():
    try:
        with open(STAMP, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


def save_stamp(stamp):
    try:
        with open(STAMP, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(stamp, f, ensure_ascii=False, indent=2)
    except OSError as e:
        print('（写指纹失败，不影响音频：%s）' % e)


def main():
    argv = [a for a in sys.argv[1:] if not a.startswith('--')]
    engine = pick_engine(sys.argv)
    os.makedirs(AUDIO, exist_ok=True)

    if engine == 'tencent':
        if not TC_ID or not TC_KEY:
            raise SystemExit('tencent 模式需要同时设置 TENCENT_SECRET_ID 和 '
                             'TENCENT_SECRET_KEY 两个环境变量')
        tts = tts_tencent
        print('engine=tencent voice=101040 智川（四川话女声） region=%s' % TC_REGION)
    elif engine == 'azure':
        if not AZURE_KEY or not AZURE_REGION:
            raise SystemExit('azure 模式需要同时设置 AZURE_SPEECH_KEY 和 '
                             'AZURE_SPEECH_REGION 两个环境变量')
        tts = tts_azure
        print('engine=azure voice=%s region=%s' % (AZURE_VOICE, AZURE_REGION))
    else:
        tts = tts_edge
        print('engine=edge（普通话底子，同音改字近似）')

    sig = voice_sig(engine)
    stamp = load_stamp()
    if FORCE:
        stamp = {'sig': sig, 'done': []}
        print('--force：忽略缓存，全部重来')
    elif stamp.get('sig') != sig:
        old = stamp.get('sig')
        print('音色变了（%s → %s），本地旧文件作废，本期全部重生成'
              % (old or '无记录', sig))
        stamp = {'sig': sig, 'done': []}
    done = set(stamp.get('done') or [])
    save_stamp(stamp)

    made = skipped = 0
    if '--manifest' not in sys.argv:
        for (i, who, text, say, prio, cd) in LINES:
            if argv and i not in argv:
                continue
            # 川渝音色本身按西南官话发音，必须读正字，不能喂注音
            spoken = say if engine == 'edge' else text
            out = os.path.join(AUDIO, 'v_%s.mp3' % i)
            # 已经生成过的直接跳过，不再请求接口（不重复计费）
            if (not FORCE and not argv and i in done
                    and os.path.exists(out) and os.path.getsize(out) > 1024):
                print('%-14s %-8s %6.1fKB  %s  [skip]'
                      % (i, who, os.path.getsize(out) / 1024.0, text))
                skipped += 1
                continue
            tts(spoken, who, out)
            done.add(i)
            stamp['sig'] = sig
            stamp['done'] = sorted(done)
            save_stamp(stamp)
            made += 1
            print('%-14s %-8s %6.1fKB  %s'
                  % (i, who, os.path.getsize(out) / 1024.0, text))

        for (i, freq, dur, text) in BEEPS:
            if argv and i not in argv:
                continue
            out = os.path.join(AUDIO, 'v_%s.wav' % i)
            make_beep(out, freq, dur)
            print('%-14s %-8s %6.1fKB  %s'
                  % (i, 'beep', os.path.getsize(out) / 1024.0, text))

    write_manifest(LINES, BEEPS)

    total = 0
    for f in os.listdir(AUDIO):
        if f.endswith('.mp3'):
            total += os.path.getsize(os.path.join(AUDIO, f))
    print('本次新生成 %d 条，跳过 %d 条；mp3 合计 %.1f KB / 台词 %d 条'
          % (made, skipped, total / 1024.0, len(LINES)))


if __name__ == '__main__':
    main()
