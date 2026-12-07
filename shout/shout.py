import datetime as dt
import math
import queue
import re
import sys
import threading
import time
import tkinter as tk
import unicodedata
from pathlib import Path
from tkinter import colorchooser, filedialog, messagebox, ttk

import numpy as np
import sounddevice as sd
from pywhispercpp.model import Model
from scipy.signal import resample_poly


def words(value):
    value = unicodedata.normalize("NFKD", value.casefold())
    value = "".join(c for c in value if not unicodedata.combining(c))
    return re.findall(r"[^\W_]+", value)


def matches(sentence, expression):
    needle = words(expression)
    return bool(needle) and f" {' '.join(needle)} " in f" {' '.join(words(sentence))} "


class Shout:
    def __init__(self, root):
        self.root = root
        root.title("SHOUT")
        root.geometry("1220x720")
        self.events = queue.SimpleQueue()
        self.history = []
        self.pending = []
        self.alert_until = 0
        self.generation = 0
        self.model = None
        self.stop_event = None
        self.devices = {}
        self.channels = []
        top = ttk.Frame(root, padding=12)
        top.pack(fill="x")
        ttk.Label(top, text="SHOUT", font=("Helvetica", 26, "bold")).pack(side="left", padx=(0, 20))
        self.select = ttk.Combobox(top, state="readonly", width=33)
        self.select.pack(side="left")
        self.select.bind("<<ComboboxSelected>>", self.configure_channels)
        self.refresh_button = ttk.Button(top, text="Atualizar entradas", command=self.refresh)
        self.refresh_button.pack(side="left")
        self.start_button = ttk.Button(top, text="Iniciar", command=self.toggle)
        self.start_button.pack(side="left")
        ttk.Button(top, text="Limpar chat", command=self.clear).pack(side="right")
        ttk.Button(top, text="Exportar chat", command=self.export).pack(side="right")
        self.status = tk.StringVar()
        ttk.Label(root, textvariable=self.status, padding=(12, 0, 12, 8)).pack(fill="x")
        main = ttk.Panedwindow(root, orient="horizontal")
        main.pack(fill="both", expand=True, padx=12, pady=(0, 12))
        inputs = ttk.Frame(main, padding=5)
        main.add(inputs, weight=0)
        ttk.Label(inputs, text="Canais de entrada").pack(anchor="w")
        canvas = tk.Canvas(inputs, width=256, highlightthickness=0)
        scroll = ttk.Scrollbar(inputs, command=canvas.yview)
        scroll.pack(side="right", fill="y")
        canvas.pack(side="left", fill="both", expand=True)
        canvas.configure(yscrollcommand=scroll.set)
        self.inputs = ttk.Frame(canvas)
        canvas.create_window((0, 0), window=self.inputs, anchor="nw")
        self.inputs.bind("<Configure>", lambda _: canvas.configure(scrollregion=canvas.bbox("all")))
        center = ttk.Frame(main, padding=5)
        main.add(center, weight=1)
        self.alert = tk.Label(center, background="#181d27", foreground="white",
                              font=("Helvetica", 25, "bold"), wraplength=500,
                              justify="left", padx=12, pady=14, highlightthickness=5)
        center.bind("<Configure>", lambda event: self.alert.configure(wraplength=max(140, event.width-40)))
        chat_scroll = ttk.Scrollbar(center)
        chat_scroll.pack(side="right", fill="y")
        self.chat = tk.Text(center, bg="#10141c", fg="#f0f3f8", state="disabled", wrap="word",
                            padx=12, pady=12, font=("Helvetica", 16),
                            yscrollcommand=chat_scroll.set)
        self.chat.pack(fill="both", expand=True)
        chat_scroll.configure(command=self.chat.yview)
        right = ttk.Frame(main, padding=5)
        main.add(right, weight=0)
        ttk.Label(right, text="Palavras e expressões de alerta").pack(anchor="w")
        ttk.Label(right, text="Uma por linha. Edição em direto.").pack(anchor="w")
        self.keywords = tk.Text(right, width=27, height=10, padx=8, pady=8)
        self.keywords.pack(fill="both", expand=True)
        ttk.Label(right, text="Vocabulário técnico para o reconhecimento\nUma expressão por linha").pack(anchor="w", pady=(12, 0))
        self.vocab = tk.Text(right, width=27, height=6)
        self.vocab.pack(fill="x")
        self.vocab.insert("1.0", "FOH\nfront of house\nmonitor mix\nsoundcheck\nstage left\nstage right\ntalkback")
        self.refresh()
        self.tick()

    def refresh(self):
        previous = self.select.get()
        self.devices = {
            f'{d["name"]} · {d["max_input_channels"]} entrada(s) [{i}]': (i, d)
            for i, d in enumerate(sd.query_devices()) if d["max_input_channels"]
        }
        self.select["values"] = list(self.devices)
        default = next((name for name, (i, _) in self.devices.items() if i == sd.default.device[0]), "")
        self.select.set(previous if previous in self.devices else default or next(iter(self.devices), ""))
        self.configure_channels()

    def configure_channels(self, _=None):
        for widget in self.inputs.winfo_children():
            widget.destroy()
        self.channels.clear()
        source = self.devices.get(self.select.get())
        self.status.set("Seleciona os canais e carrega em Iniciar." if source else "Nenhuma entrada de áudio disponível.")
        if not source:
            return
        colors = ("#80caff", "#7ee2a3", "#ffae6d", "#d4a7ff", "#ff96b0", "#ffe27a",
                  "#69e1de", "#b9dc78", "#f7baff", "#9aaeff", "#fa777e", "#8ce1bc",
                  "#f9cf9f", "#75a4f5", "#e7a5a5", "#a9f3f7", "#efa4d5", "#cfc6fb",
                  "#ffd1e1", "#c1cdf3", "#dfc080", "#84b5a8", "#f89db5", "#bedbff")
        for idx in range(min(24, source[1]["max_input_channels"])):
            enabled = tk.BooleanVar(value=idx == 0)
            name = tk.StringVar(value="Técnico de Monitores" if idx == 0 else f"Canal {idx+1}")
            color = tk.StringVar(value=colors[idx])
            ttk.Checkbutton(self.inputs, text=f"{idx+1:02d}", variable=enabled).grid(row=idx, column=0)
            ttk.Entry(self.inputs, textvariable=name, width=16).grid(row=idx, column=1, pady=2)
            button = tk.Button(self.inputs, text="●", foreground=color.get(), background="#242a35")
            button.configure(command=lambda c=color, b=button: self.pick_color(c, b))
            button.grid(row=idx, column=2)
            self.channels.append((enabled, name, color))

    def pick_color(self, color, button):
        _, chosen = colorchooser.askcolor(color.get(), parent=self.root)
        if chosen:
            color.set(chosen)
            button.configure(foreground=chosen)

    def toggle(self):
        if self.stop_event:
            self.stop_event.set()
            self.start_button.configure(state="disabled")
            self.status.set("A fechar a captação e a transcrever as últimas frases…")
            return
        selected = [i for i, (enabled, _, _) in enumerate(self.channels) if enabled.get()]
        if not selected:
            messagebox.showinfo("SHOUT", "Ativa pelo menos um canal.")
            return
        device, info = self.devices[self.select.get()]
        vocab = " ".join(self.vocab.get("1.0", "end").split())
        self.stop_event = threading.Event()
        self.start_button.configure(text="Parar")
        self.refresh_button.configure(state="disabled")
        self.select.configure(state="disabled")
        self.status.set("A preparar o reconhecimento. Na primeira utilização, o modelo é descarregado.")
        threading.Thread(target=self.capture, args=(device, int(info["default_samplerate"]), selected,
                         vocab, self.stop_event), daemon=True).start()

    def capture(self, device, rate, selected, vocab, stop):
        packets = queue.Queue(maxsize=250)
        phrases = {idx: [] for idx in selected}
        silence = {idx: 0 for idx in selected}
        started = {idx: 0 for idx in selected}
        jobs = queue.Queue(maxsize=96)

        def callback(audio, frames, timing, status):
            try:
                packets.put_nowait((self.generation, audio[:, selected].copy(), time.time()))
            except queue.Full:
                self.events.put(("status", "Captação sobrecarregada. Reduz o número de canais ativos."))

        def send(idx, generation):
            if len(phrases[idx]) >= 3:
                try:
                    jobs.put_nowait((generation, idx, started[idx], np.concatenate(phrases[idx])))
                except queue.Full:
                    self.events.put(("status", "Transcrição sobrecarregada. Algumas frases perderam-se."))
            phrases[idx].clear()
            silence[idx] = 0

        def decode():
            while True:
                job = jobs.get()
                if job is None:
                    return
                generation, idx, timestamp, audio = job
                if generation != self.generation:
                    continue
                try:
                    factor = math.gcd(rate, 16000)
                    pcm = resample_poly(audio, 16000 // factor, rate // factor).astype(np.float32)
                    options = dict(language="pt", translate=False, no_context=True)
                    if vocab:
                        options["initial_prompt"] = f"Conversa em português de Portugal. Termos técnicos: {vocab}."
                    segments = self.model.transcribe(pcm, **options)
                    sentence = " ".join(segment.text.strip() for segment in segments).strip()
                    if sentence:
                        self.events.put(("line", generation, idx, timestamp, sentence))
                except Exception as error:
                    self.events.put(("status", f"Erro de transcrição: {error}"))

        decoder = None
        generation = self.generation
        try:
            if self.model is None:
                self.model = Model("base", n_threads=4, print_progress=False,
                                   print_realtime=False, print_timestamps=False)
            if stop.is_set():
                return
            decoder = threading.Thread(target=decode, daemon=True)
            decoder.start()
            block = round(rate * .08)
            with sd.InputStream(device=device, channels=max(selected)+1, samplerate=rate,
                                blocksize=block, dtype="float32", callback=callback):
                self.events.put(("status", f"A escutar {len(selected)} canal/canais."))
                while not stop.is_set():
                    try:
                        packet_generation, audio, timestamp = packets.get(timeout=.15)
                    except queue.Empty:
                        continue
                    if packet_generation != self.generation:
                        continue
                    if packet_generation != generation:
                        generation = packet_generation
                        for idx in selected:
                            phrases[idx].clear()
                            silence[idx] = 0
                    for column, idx in enumerate(selected):
                        samples = audio[:, column]
                        voiced = np.sqrt(np.mean(samples * samples)) >= .003
                        if voiced and not phrases[idx]:
                            started[idx] = timestamp
                        if voiced or phrases[idx]:
                            phrases[idx].append(samples)
                            silence[idx] = 0 if voiced else silence[idx] + 1
                            if silence[idx] >= 7 or len(phrases[idx]) >= 100:
                                send(idx, generation)
                for idx in selected:
                    send(idx, generation)
        except Exception as error:
            self.events.put(("error", str(error)))
        finally:
            if decoder:
                jobs.put(None)
                decoder.join()
            self.events.put(("stopped",))

    def tick(self):
        for _ in range(100):
            try:
                event = self.events.get_nowait()
            except queue.Empty:
                break
            kind, *payload = event
            if kind == "line" and payload[0] == self.generation:
                _, idx, timestamp, sentence = payload
                _, name, color = self.channels[idx]
                label = name.get().strip() or f"Canal {idx+1}"
                clock = dt.datetime.fromtimestamp(timestamp).strftime("%H:%M:%S")
                self.history.append(f"{clock}  {label}  {sentence}")
                self.chat.configure(state="normal")
                self.chat.tag_configure(color.get(), foreground=color.get())
                self.chat.insert("end", f"{clock}  {label}\n", color.get())
                self.chat.insert("end", f"{sentence}\n\n")
                self.chat.configure(state="disabled")
                self.chat.see("end")
                if any(matches(sentence, term) for term in self.keywords.get("1.0", "end").splitlines()):
                    self.pending.append((label, color.get(), sentence))
            elif kind in ("status", "error"):
                self.status.set(payload[0])
                if kind == "error":
                    messagebox.showerror("Erro de áudio", payload[0])
            elif kind == "stopped":
                self.stop_event = None
                self.start_button.configure(text="Iniciar", state="normal")
                self.refresh_button.configure(state="normal")
                self.select.configure(state="readonly")
                self.status.set("Captação parada.")
        now = time.monotonic()
        if now >= self.alert_until:
            if self.pending:
                label, color, sentence = self.pending.pop(0)
                self.alert.configure(text=f"{label}\n{sentence}", foreground=color)
                self.alert.pack(before=self.chat, fill="x", pady=(0, 8))
                self.alert_until = now + 5
            else:
                self.alert.pack_forget()
        if self.alert_until > now:
            self.alert.configure(highlightbackground="#ff394b" if int(now * 4) % 2 else "#181d27")
        self.root.after(70, self.tick)

    def clear(self):
        self.generation += 1
        self.history.clear()
        self.pending.clear()
        self.alert_until = 0
        self.alert.pack_forget()
        self.chat.configure(state="normal")
        self.chat.delete("1.0", "end")
        self.chat.configure(state="disabled")

    def export(self):
        target = filedialog.asksaveasfilename(defaultextension=".txt",
            initialfile=f"SHOUT_{dt.date.today()}.txt", filetypes=[("Texto", "*.txt")])
        if target:
            try:
                Path(target).write_text("\n".join(self.history) + "\n", encoding="utf-8")
            except OSError as error:
                messagebox.showerror("Erro ao exportar", str(error))


if __name__ == "__main__":
    if "--check-runtime" in sys.argv:
        sd.query_devices()
        sys.exit(0)
    root = tk.Tk()
    Shout(root)
    root.mainloop()
