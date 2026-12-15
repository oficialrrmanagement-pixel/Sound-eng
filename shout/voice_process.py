"""Private, inherited socket. A native decoder failure must not take Tk down."""
import json, os, socket, struct, subprocess, sys, time, logging
from pathlib import Path

def read_exact(sock, n):
    buf=bytearray()
    while len(buf)<n:
        part=sock.recv(n-len(buf))
        if not part:
            raise EOFError
        buf.extend(part)
    return buf

def send(sock, data):
    blob=json.dumps(data,ensure_ascii=False).encode()
    sock.sendall(struct.pack('!I',len(blob))+blob)

def receive(sock):
    n=struct.unpack('!I',read_exact(sock,4))[0]
    if n>1048576:
        raise OSError('Invalid response length')
    return json.loads(read_exact(sock,n))

def worker(fd, model_name):
    with socket.socket(fileno=fd) as sock:
        try:
            import numpy as np
            from pywhispercpp.model import Model
            model=Model(model_name, n_threads=min(6,max(2,(os.cpu_count() or 4)-2)),
                        params_sampling_strategy=1,print_progress=False,
                        print_realtime=False,print_timestamps=False)
            send(sock,dict(ready=True))
        except Exception as exc:
            send(sock,dict(error=str(exc) or type(exc).__name__))
            return
        while True:
            try:
                request=receive(sock)
                if request is None:
                    return
                size, options=request
                if size<4 or size>4000000 or size%4:
                    return
                pcm=np.frombuffer(read_exact(sock,size),dtype=np.float32)
            except (OSError, EOFError):
                return
            try:
                segments=model.transcribe(pcm,**options)
                reply=dict(text=' '.join(s.text.strip() for s in segments).strip())
            except Exception as exc:
                reply=dict(error=str(exc) or type(exc).__name__)
            send(sock,reply)

class Voice:
    def __init__(self, name, stop):
        self.name=name
        self.stop=stop
        self.proc=self.sock=None
        self.last_restart=None

    def close(self):
        if self.sock:
            self.sock.close()
            self.sock=None
        if self.proc:
            try:
                self.proc.wait(timeout=1)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait()
            self.proc=None

    def wait(self,seconds,loading=False):
        end=time.monotonic()+seconds
        self.sock.settimeout(.3)
        while True:
            if loading and self.stop.is_set():
                raise InterruptedError
            if time.monotonic()>end:
                raise TimeoutError('SHOUT voice timeout')
            try:
                if not self.sock.recv(1,socket.MSG_PEEK):
                    raise EOFError
                break
            except socket.timeout:
                continue
        self.sock.settimeout(5)
        result=receive(self.sock)
        if 'error' in result:
            raise RuntimeError(result['error'])
        return result

    def start(self):
        cmd=[sys.executable]
        if not getattr(sys,'frozen',False):
            cmd.append(str(Path(__file__).with_name('shout.py')))
        self.sock, child=socket.socketpair()
        with child:
            fd=child.fileno()
            self.proc=subprocess.Popen(cmd+['--voice-worker',str(fd),self.name],
                pass_fds=(fd,),stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL)
        try:
            self.wait(1800,loading=True)
        except (OSError,EOFError) as exc:
            if self.stop.is_set():
                raise InterruptedError from exc
            raise RuntimeError('SHOUT voice startup failed') from exc

    def transcribe(self,pcm,options):
        for attempt in range(2):
            try:
                send(self.sock,[pcm.nbytes,options])
                self.sock.sendall(pcm.tobytes())
                return self.wait(90)['text']
            except (EOFError,OSError) as exc:
                logging.warning('Voice disconnected: %s, exit=%s',type(exc).__name__,self.proc.poll())
                self.close()
                if self.stop.is_set():
                    raise InterruptedError from exc
                now=time.monotonic()
                if attempt or self.last_restart is not None and now-self.last_restart<60:
                    raise ConnectionError('SHOUT voice stopped') from exc
                self.last_restart=now
                try:
                    self.start()
                except InterruptedError:
                    raise
                except Exception as cause:
                    raise ConnectionError('SHOUT voice restart failed') from cause

def verify(model):
    import threading,numpy as np
    v=Voice(model,threading.Event())
    try:
        v.start()
        x=np.zeros(32000,dtype=np.float32)
        options=dict(language='pt',translate=False,no_context=True,initial_prompt='Teste FOH.')
        assert isinstance(v.transcribe(x,options),str)
        v.proc.kill()
        v.proc.wait()
        assert isinstance(v.transcribe(x,options),str)
        assert v.last_restart is not None
        print('Isolated decoder recovered')
    finally:
        v.close()
