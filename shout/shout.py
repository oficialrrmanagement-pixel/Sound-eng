import datetime as dt

TEAM_DUCK_LOGO = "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"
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
        root.title("Team Duck SHOUT")
        root.configure(background="#07100b")
        root.minsize(1000, 540)
        self.apply_theme()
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
        self.active_channels = ()
        self.channel_buttons = []
        self.channel_count = tk.StringVar(value="0 canais ativos")
        top = ttk.Frame(root, padding=12)
        top.pack(fill="x")
        self.brand_logo = tk.PhotoImage(data=TEAM_DUCK_LOGO).subsample(2, 2)
        root.iconphoto(True, self.brand_logo)
        brand = ttk.Frame(top)
        brand.pack(side="left", padx=(0, 22))
        ttk.Label(brand, image=self.brand_logo, style="Brand.TLabel").pack()
        ttk.Label(brand, text="SHOUT", style="Brand.TLabel",
                  font=("Helvetica", 25, "bold")).pack(pady=(1, 0))
        self.select = ttk.Combobox(top, state="readonly", width=27)
        self.select.pack(side="left")
        self.select.bind("<<ComboboxSelected>>", self.configure_channels)
        self.refresh_button = ttk.Button(top, text="Atualizar entradas", command=self.refresh)
        self.refresh_button.pack(side="left")
        self.start_button = ttk.Button(top, text="Iniciar", style="Accent.TButton", command=self.toggle)
        self.start_button.pack(side="left")
        ttk.Button(top, text="Limpar chat", command=self.clear).pack(side="right")
        ttk.Button(top, text="Exportar chat", command=self.export).pack(side="right")
        self.status = tk.StringVar()
        ttk.Label(root, textvariable=self.status, padding=(12, 0, 12, 8)).pack(fill="x")
        main = ttk.Panedwindow(root, orient="horizontal")
        main.pack(fill="both", expand=True, padx=12, pady=(0, 12))
        inputs = ttk.Frame(main, padding=5)
        inputs.configure(style="Panel.TFrame")
        main.add(inputs, weight=0)
        ttk.Label(inputs, text="Canais de entrada").pack(anchor="w")
        ttk.Label(inputs, textvariable=self.channel_count).pack(anchor="w", pady=(1, 7))
        canvas = tk.Canvas(inputs, width=298, highlightthickness=0, background="#101d15")
        scroll = ttk.Scrollbar(inputs, command=canvas.yview)
        scroll.pack(side="right", fill="y")
        canvas.pack(side="left", fill="both", expand=True)
        canvas.configure(yscrollcommand=scroll.set)
        self.inputs = ttk.Frame(canvas)
        canvas.create_window((0, 0), window=self.inputs, anchor="nw")
        self.inputs.bind("<Configure>", lambda _: canvas.configure(scrollregion=canvas.bbox("all")))
        center = ttk.Frame(main, padding=5)
        main.add(center, weight=1)
        self.alert = tk.Label(center, background="#14251a", foreground="white",
                              font=("Helvetica", 25, "bold"), wraplength=500,
                              justify="left", padx=12, pady=14, highlightthickness=5)
        center.bind("<Configure>", lambda event: self.alert.configure(wraplength=max(140, event.width-40)))
        chat_scroll = ttk.Scrollbar(center)
        chat_scroll.pack(side="right", fill="y")
        self.chat = tk.Text(center, bg="#090f0b", fg="#f1f5ee", state="disabled", wrap="word",
                            padx=12, pady=12, font=("Helvetica", 16),
                            yscrollcommand=chat_scroll.set)
        self.chat.pack(fill="both", expand=True)
        chat_scroll.configure(command=self.chat.yview)
        right = ttk.Frame(main, padding=5)
        right.configure(style="Panel.TFrame")
        main.add(right, weight=0)
        ttk.Label(right, text="Palavras e expressões de alerta").pack(anchor="w")
        ttk.Label(right, text="Uma por linha. Edição em direto.").pack(anchor="w")
        self.keywords = tk.Text(right, width=27, height=10, padx=8, pady=8, **self.editor_colors)
        self.keywords.pack(fill="both", expand=True)
        ttk.Label(right, text="Vocabulário técnico para o reconhecimento\nUma expressão por linha").pack(anchor="w", pady=(12, 0))
        self.vocab = tk.Text(right, width=27, height=6, padx=8, pady=8, **self.editor_colors)
        self.vocab.pack(fill="x")
        self.vocab.insert("1.0", "FOH\nfront of house\nmonitor mix\nsoundcheck\nstage left\nstage right\ntalkback")
        self.refresh()
        self.tick()

    def apply_theme(self):
        style = ttk.Style(self.root)
        style.theme_use("clam")
        style.configure(".", background="#101d15", foreground="#f1f5ee",
                        fieldbackground="#0a140d", bordercolor="#263b2b",
                        lightcolor="#263b2b", darkcolor="#14251a",
                        troughcolor="#0a140d", insertcolor="#f1f5ee",
                        selectbackground="#254a24", selectforeground="#ffffff")
        style.configure("TFrame", background="#07100b")
        style.configure("Panel.TFrame", background="#101d15")
        style.configure("Brand.TLabel", background="#07100b", foreground="#8ce94b")
        style.configure("TButton", padding=(9, 6), borderwidth=1)
        style.configure("Accent.TButton", background="#8ce94b", foreground="#11230c")
        style.map("TButton", background=[("active", "#24432b")])
        style.map("Accent.TButton", background=[("active", "#adf578"), ("disabled", "#263b2b")])
        style.map("TCombobox", fieldbackground=[("readonly", "#101d15")],
                  foreground=[("readonly", "#f1f5ee")])
        self.root.option_add("*TCombobox*Listbox.background", "#101d15")
        self.root.option_add("*TCombobox*Listbox.foreground", "#f1f5ee")
        self.editor_colors = dict(background="#090f0b", foreground="#f1f5ee",
                                  insertbackground="#8ce94b", selectbackground="#254a24",
                                  highlightbackground="#263b2b", highlightcolor="#8ce94b",
                                  relief="flat", highlightthickness=1)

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
        self.channel_buttons.clear()
        self.active_channels = ()
        self.channel_count.set("0 canais ativos")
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
            ttk.Label(self.inputs, text=f"{idx+1:02d}").grid(row=idx, column=0, padx=(0, 3))
            ttk.Entry(self.inputs, textvariable=name, width=13).grid(row=idx, column=1, pady=2)
            button = tk.Button(self.inputs, text="●", foreground=color.get(), background="#15271b")
            button.configure(command=lambda c=color, b=button: self.pick_color(c, b))
            button.grid(row=idx, column=2)
            control = ttk.Button(self.inputs, width=8, command=lambda index=idx: self.toggle_channel(index))
            control.grid(row=idx, column=3, padx=(3, 0), pady=2)
            self.channels.append((enabled, name, color))
            self.channel_buttons.append(control)
        self.update_active_channels()

    def toggle_channel(self, index):
        enabled, _, _ = self.channels[index]
        enabled.set(not enabled.get())
        self.update_active_channels()

    def update_active_channels(self):
        selected = []
        for index, ((enabled, _, _), button) in enumerate(zip(self.channels, self.channel_buttons)):
            active = enabled.get()
            button.configure(text="Retirar" if active else "Adicionar",
                             style="Accent.TButton" if active else "TButton")
            if active:
                selected.append(index)
        self.active_channels = tuple(selected)
        self.channel_count.set(f"{len(selected)} de {len(self.channels)} canais ativos")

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
        if not self.active_channels:
            messagebox.showinfo("Team Duck SHOUT", "Ativa pelo menos um canal.")
            return
        device, info = self.devices[self.select.get()]
        vocab = " ".join(self.vocab.get("1.0", "end").split())
        self.stop_event = threading.Event()
        self.start_button.configure(text="Parar")
        self.refresh_button.configure(state="disabled")
        self.select.configure(state="disabled")
        self.status.set("A preparar o reconhecimento. Na primeira utilização, o modelo é descarregado.")
        threading.Thread(target=self.capture, args=(device, int(info["default_samplerate"]), len(self.channels),
                         vocab, self.stop_event), daemon=True).start()

    def capture(self, device, rate, channel_count, vocab, stop):
        packets = queue.Queue(maxsize=250)
        channels = range(channel_count)
        phrases = {idx: [] for idx in channels}
        silence = {idx: 0 for idx in channels}
        started = {idx: 0 for idx in channels}
        jobs = queue.Queue(maxsize=96)

        def callback(audio, frames, timing, status):
            try:
                active = self.active_channels
                packets.put_nowait((self.generation, active, audio[:, active].copy(), time.time()))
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
            with sd.InputStream(device=device, channels=channel_count, samplerate=rate,
                                blocksize=block, dtype="float32", callback=callback):
                self.events.put(("status", "Captação em curso. Podes adicionar ou retirar canais."))
                previous_active = ()
                while not stop.is_set():
                    try:
                        packet_generation, active, audio, timestamp = packets.get(timeout=.15)
                    except queue.Empty:
                        continue
                    if packet_generation != self.generation:
                        continue
                    if packet_generation != generation:
                        generation = packet_generation
                        for idx in channels:
                            phrases[idx].clear()
                            silence[idx] = 0
                    for idx in previous_active:
                        if idx not in active:
                            send(idx, generation)
                    previous_active = active
                    for column, idx in enumerate(active):
                        samples = audio[:, column]
                        voiced = np.sqrt(np.mean(samples * samples)) >= .003
                        if voiced and not phrases[idx]:
                            started[idx] = timestamp
                        if voiced or phrases[idx]:
                            phrases[idx].append(samples)
                            silence[idx] = 0 if voiced else silence[idx] + 1
                            if silence[idx] >= 7 or len(phrases[idx]) >= 100:
                                send(idx, generation)
                for idx in channels:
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
            self.alert.configure(highlightbackground="#ff394b" if int(now * 4) % 2 else "#14251a")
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
