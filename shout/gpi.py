"""OSC GPIO input and rising-edge detection for SHOUT."""
import re
import socket
import struct

ADDRESS = re.compile(r"/[A-Za-z0-9_./-]{1,199}\Z")


def _osc_string(data, offset):
    end = data.index(b"\0", offset)
    next_offset = (end + 4) & ~3
    if next_offset > len(data) or any(data[end:next_offset]):
        raise ValueError("Invalid OSC string padding")
    return data[offset:end].decode("utf-8"), next_offset


def osc_signals(data, depth=0):
    """Parse switch messages containing a single 0/1 or OSC boolean."""
    if len(data) > 4096 or depth > 3 or len(data) % 4:
        return []
    try:
        if data.startswith(b"#bundle\0"):
            if len(data) < 16 or data[8:16] != b"\0" * 7 + b"\1":
                return []
            result = []
            offset = 16
            while offset < len(data):
                size = struct.unpack_from(">I", data, offset)[0]
                offset += 4
                if size == 0 or offset + size > len(data):
                    return []
                result.extend(osc_signals(data[offset:offset+size], depth+1))
                offset += size
            return result
        address, offset = _osc_string(data, 0)
        kind, offset = _osc_string(data, offset)
        if not ADDRESS.fullmatch(address):
            return []
        if kind in (",i", ",f") and len(data) == offset + 4:
            value = struct.unpack_from(">" + kind[1], data, offset)[0]
        elif kind in (",T", ",F") and offset == len(data):
            value = kind == ",T"
        else:
            return []
        return [(address, bool(value))] if value in (0, 1) else []
    except (ValueError, struct.error):
        return []


class SignalInput:
    def __init__(self):
        self.socket = None
        self.edges = {}

    def start(self, port):
        receiver = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            receiver.bind(("", port))
            receiver.setblocking(False)
        except OSError:
            receiver.close()
            raise
        self.stop()
        self.socket = receiver

    def stop(self):
        if self.socket is not None:
            self.socket.close()
        self.socket = None
        self.edges.clear()

    def poll(self):
        if self.socket is None:
            return
        for _ in range(32):
            try:
                packet, (sender, _) = self.socket.recvfrom(4097)
            except BlockingIOError:
                return
            for address, high in osc_signals(packet):
                yield sender, address, high

    def rising(self, address, high):
        previous = self.edges.get(address, False)
        self.edges[address] = high
        return high and not previous
