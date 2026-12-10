"""Receive RRCS GPI changes through the published XML-RPC interface."""
import http.client
from ipaddress import IPv4Address
from queue import Empty, Full, Queue
import socket
import threading
from secrets import randbelow
from xmlrpc.client import ServerProxy, Transport
from xmlrpc.server import SimpleXMLRPCRequestHandler, SimpleXMLRPCServer


def transaction_key():
    return f"C{randbelow(10**10):010d}"


class TimedTransport(Transport):
    def make_connection(self, host):
        return http.client.HTTPConnection(host, timeout=3)


class EventHandler(SimpleXMLRPCRequestHandler):
    rpc_paths = ("/", "/RPC2")

    def setup(self):
        self.request.settimeout(1)
        super().setup()

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if not 0 < length <= 8192:
            self.send_error(400)
            return
        body = self.rfile.read(length)
        try:
            markup = body.decode("utf-8")
        except UnicodeDecodeError:
            self.send_error(400)
            return
        if "<!" in markup or "\x00" in markup or len(body) != length:
            self.send_error(400)
            return
        response = self.server._marshaled_dispatch(body)
        self.send_response(200)
        self.send_header("Content-Type", "text/xml")
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        self.wfile.write(response)

    def log_message(self, *_):
        pass


class CallbackServer(SimpleXMLRPCServer):
    def verify_request(self, _request, client_address):
        return client_address[0] == self.rrcs_host


class RrcsInput:
    def __init__(self):
        self.events = Queue(maxsize=256)
        self.server = None
        self.client_ip = None
        self.endpoint = None

    def _receive(self, key, net, node, port, slot, gpi, state):
        parts = (net, node, port, slot, gpi)
        if any(type(part) is not int or part < 0 for part in parts) or type(state) is not bool:
            return [key, 14]
        address = "/rrcs/gpi/" + "/".join(str(part) for part in parts)
        try:
            self.events.put_nowait((self.server.rrcs_host, address, state))
        except Full:
            return [key, 14]
        return [key, 0]

    def _remote(self):
        return ServerProxy(self.endpoint, transport=TimedTransport())

    def start(self, host, port, callback_port):
        host = str(IPv4Address(host))
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as route:
            route.connect((host, port))
            self.client_ip = route.getsockname()[0]
        self.endpoint = f"http://{host}:{port}/RPC2"
        callback = CallbackServer((self.client_ip, callback_port), EventHandler, logRequests=False)
        callback.rrcs_host = host
        self.server = callback
        callback.register_function(self._receive, "GpInputChange")
        thread = threading.Thread(target=callback.serve_forever, kwargs={"poll_interval": .1}, daemon=True)
        thread.start()
        key = transaction_key()
        try:
            with self._remote() as remote:
                response = remote.RegisterForGpInputChange(key, self.client_ip, callback.server_address[1])
            if not isinstance(response, (list, tuple)) or len(response) != 2 or response[0] != key or response[1] != 0:
                raise RuntimeError(f"O RRCS recusou a subscrição GPI: {response!r}")
        except Exception:
            self.stop(unregister=False)
            raise
        return self.client_ip, callback.server_address[1]

    def stop(self, unregister=True):
        if self.server is None:
            return
        try:
            if unregister:
                with self._remote() as remote:
                    remote.UnregisterForGpInputChange(transaction_key(), self.client_ip)
        finally:
            self.server.shutdown()
            self.server.server_close()
            self.server = None
            for _ in self.poll():
                pass
            self.events = Queue(maxsize=256)

    def poll(self):
        for _ in range(32):
            try:
                yield self.events.get_nowait()
            except Empty:
                return
