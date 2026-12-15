import csv
import datetime as dt
import json
from ipaddress import IPv4Address

TEAM_DUCK_LOGO = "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"
import math
import os
import random
from collections import deque
import queue
import re
import sys
import tempfile
import subprocess
import threading
import time
import languages as lang
from languages import tr
import tkinter as tk
import unicodedata
from pathlib import Path
from tkinter import colorchooser, filedialog, messagebox, ttk

import numpy as np
if sys.platform == 'win32':
    os.environ.setdefault("SD_ENABLE_ASIO", "1")
    if sys.stdout is None:
        sys.stdout = open(os.devnull, 'w')
    if sys.stderr is None:
        sys.stderr = open(os.devnull, 'w')
import sounddevice as sd
from gnomes import MASCOTS
from remote import Remote
from gpi import ADDRESS, SignalInput
from rrcs import RrcsInput
if sys.platform == 'win32':
    from windows_update import DISPLAY_VERSION as VERSION, VERSION as BUILD, install_update, prepare_update
else:
    from updater import DISPLAY_VERSION as VERSION, VERSION as BUILD, install_update, prepare_update
from pywhispercpp.model import Model
from scipy.signal import resample_poly


def words(value):
    value = unicodedata.normalize("NFKD", value.casefold())
    value = "".join(c for c in value if not unicodedata.combining(c))
    return re.findall(r"[^\W_]+", value)


RECOGNITION_MODELS = {
    "Turbo · melhor leitura": "large-v3-turbo-q5_0",
    "Precisão · Medium": "medium-q5_0",
    "Rápido · Small": "small",
}

LIVE_SOUND_TERMS = (
    "backing track", "line check", "DI", "jack", "XLR", "Speakon", "FOH",
    "ROH", "PA", "IEM", "front of house", "soundcheck", "talkback", "stagebox",
    "patch", "input list", "monitor mix", "wedge", "sidefill", "front fill",
    "delay", "sub", "mute", "gain", "PFL", "phantom power", "feedback", "RF",
    "stage left", "stage right", "split", "Dante", "AES50", "TRS",
)

SPOKEN_LETTERS = {
    "f": {"f", "efe", "ef"}, "o": {"o", "oh", "ou"}, "h": {"h", "aga", "aitch"},
    "r": {"r", "erre", "ar"}, "p": {"p", "pe", "pi"}, "a": {"a", "ah", "ei"},
    "i": {"i", "ai"}, "m": {"m", "eme", "em"}, "s": {"s", "esse", "es"},
    "c": {"c", "ce", "si"}, "d": {"d", "de", "di"}, "e": {"e", "eh"},
    "l": {"l", "ele", "el"}, "x": {"x", "xis", "ex"},
}


def matches(sentence, expression):
    spoken = words(sentence)
    configured = words(expression)
    if not configured:
        return False

    spelling = "".join(configured)
    if spelling in {"backintrack", "backingtrack"}:
        return any("".join(spoken[offset:offset+width]) in {"backintrack", "backingtrack"}
                   for width in (1, 2, 3) for offset in range(len(spoken) - width + 1))
    is_acronym = (
        2 <= len(spelling) <= 6 and
        (expression.strip().isupper() and len(configured) == 1
         or len(configured) > 1 and all(len(part) == 1 for part in configured)
         or spelling in {"foh", "roh", "pa", "di", "rf", "iem", "lx", "xlr", "pfl", "trs"})
    )
    if is_acronym:
        if spelling in spoken:
            return True
        aliases = [SPOKEN_LETTERS.get(letter, {letter}) for letter in spelling]
        return any(all(token in variants for token, variants in zip(spoken[offset:offset+len(aliases)], aliases))
                   for offset in range(len(spoken) - len(aliases) + 1))

    width = len(configured)
    return any(spoken[offset:offset+width] == configured for offset in range(len(spoken) - width + 1))


class Shout:
    def __init__(self, root):
        self.root = root
        root.title(f"Team Duck SHOUT {VERSION}")
        self.prepared_update = None
        self.exit_choice = None
        self.close_dialog = None
        data = Path(os.environ["LOCALAPPDATA"]) if sys.platform == "win32" else Path.home() / "Library" / "Application Support"
        self.session_file = data / "Team Duck SHOUT" / "last-session.json"
        root.configure(background="#151614")
        root.minsize(1000, 540)
        self.apply_theme()
        root.geometry("1330x800")
        self.events = queue.SimpleQueue()
        self.remote = Remote(MASCOTS)
        self.history = []
        self.meters = []
        self.levels = {}
        self.clip_until = {}
        self.pending = []
        self.gpi = SignalInput()
        self.rrcs = RrcsInput()
        self.rrcs_settings = ('', 8193, 9010)
        self.rrcs_connected = False
        self.rrcs_busy = False
        self.gpi_rules = {}
        self.gpi_port = 9000
        self.gpi_window = None
        self.gpi_learning = False
        self.alert_terms = ()
        self.vocab_terms = ()
        self.alert_until = 0
        self.generation = 0
        self.model = None
        self.model_name = None
        self.mascots = []
        self.last_mascot = None
        self.alert_started = 0
        self.animations = tk.BooleanVar(value=True)
        self.stop_event = None
        self.devices = {}
        self.channels = []
        self.active_routes = ()
        self.input_options = {}
        self.source_labels = {}
        self.matrix_window = None
        self.routing_locked = tk.BooleanVar(value=False)
        self.matrix_undo = None
        self.matrix_events = deque(maxlen=50)
        self.channel_buttons = []
        self.channel_cards = []
        self.channel_color_buttons = []
        self.channel_count = tk.StringVar(value="0 canais ativos")
        top = ttk.Frame(root, padding=(16, 10), style="Panel.TFrame")
        top.pack(fill="x")
        self.brand_logo = tk.PhotoImage(data=TEAM_DUCK_LOGO).subsample(2, 2)
        root.iconphoto(True, self.brand_logo)
        brand = ttk.Frame(top, style="Panel.TFrame")
        brand.pack(side="left", padx=(0, 22))
        ttk.Label(brand, image=self.brand_logo, style="Brand.TLabel").pack(side="left", padx=(0, 9))
        identity = ttk.Frame(brand, style="Panel.TFrame")
        identity.pack(side="left")
        ttk.Label(identity, text="TEAM DUCK", style="Brand.TLabel").pack(anchor="w")
        ttk.Label(identity, text="SHOUT", style="Heading.TLabel",
                  font=("Helvetica", 25, "bold")).pack(anchor="w")
        self.version_text=VERSION
        self.ver_label=ttk.Label(identity, text=tr('VERSÃO {}', VERSION), style="Muted.TLabel")
        self.ver_label.pack(anchor="w")
        self.checking = self.manual_check = self.install_on_exit = False
        self.update_button = ttk.Button(top, text=tr('↻ Atualizar'), style="Accent.TButton",
                                        command=lambda: self.check_update(True))
        self.update_button.pack(side="left", padx=(0, 10))
        self.refresh_button = ttk.Button(top, text=tr('Atualizar entradas'), command=self.refresh)
        self.refresh_button.pack(side="left")
        self.start_button = ttk.Button(top, text=tr('Iniciar'), style="Accent.TButton", command=self.toggle)
        self.start_button.pack(side="left")
        patch_bar = ttk.Frame(root, padding=(16, 4), style="Panel.TFrame")
        patch_bar.pack(fill="x")
        ttk.Button(patch_bar, text=tr('Limpar chat'), command=self.clear).pack(side="right")
        ttk.Button(patch_bar, text=tr('Exportar chat'), command=self.export).pack(side="right")
        ttk.Button(patch_bar, text=tr('Abrir patch'), command=self.load_patch).pack(side="left", padx=(8, 0))
        ttk.Button(patch_bar, text=tr('Guardar patch'), command=self.save_patch).pack(side="left")
        ttk.Button(top, text=tr('Matriz'), command=self.open_matrix).pack(side="left", padx=(5, 0))
        ttk.Button(top, text=tr('GPI / Sinais'), command=self.open_gpi).pack(side="left", padx=(5, 0))
        ttk.Button(patch_bar, text=tr('Guardar preset'), command=self.save_preset).pack(side="left", padx=(8, 0))
        ttk.Button(patch_bar, text=tr('Carregar preset'), command=self.load_preset).pack(side="left")
        ttk.Label(patch_bar, textvariable=self.channel_count, style="Muted.TLabel").pack(side="left", padx=14)
        self.status = tk.StringVar()
        session_bar = ttk.Frame(root, padding=(12, 0, 12, 8))
        session_bar.pack(fill="x")
        ttk.Button(session_bar, text="Remote · iPad", command=lambda: self.remote.show(root), style="Accent.TButton").pack(side="left", padx=(0, 10))
        ttk.Label(session_bar, textvariable=self.status).pack(side="left", fill="x", expand=True)
        ttk.Label(session_bar, text=tr('Motor de voz')).pack(side="left", padx=(10, 5))
        self.model_selector = ttk.Combobox(session_bar, state="readonly", width=23,
                                          values=list(RECOGNITION_MODELS))
        self.model_keys=list(RECOGNITION_MODELS)
        self.model_selector.current(1)
        footer=ttk.Frame(root)
        footer.pack(side='bottom',fill='x',padx=14,pady=(0,6))
        self.interface=ttk.Combobox(footer,values=lang.NAMES,width=12,state='readonly')
        self.speech=ttk.Combobox(footer,values=lang.NAMES,width=12,state='readonly')
        for ctrl,title in ((self.interface,tr('Idioma')),(self.speech,tr('Fala'))):
            ctrl.current(0)
            ttk.Label(footer,text=title).pack(side='left')
            ctrl.pack(side='left',padx=(4,14))
        self.interface.bind('<<ComboboxSelected>>',lambda _:lang.switch(self,lang.LANGS[self.interface.current()]))
        self.model_selector.pack(side="left")
        main = ttk.Panedwindow(root, orient="horizontal")
        main.pack(fill="both", expand=True, padx=12, pady=(0, 12))
        inputs = ttk.Frame(main, padding=10)
        inputs.configure(style="Panel.TFrame")
        main.add(inputs, weight=0)
        ttk.Label(inputs, text=tr('Canais de entrada'), style="Heading.TLabel").pack(anchor="w")
        ttk.Label(inputs, text=tr('Escolhe a entrada de som em cada canal.')).pack(anchor="w", pady=(0, 7))
        canvas = tk.Canvas(inputs, width=400, highlightthickness=0, background="#22231f")
        scroll = ttk.Scrollbar(inputs, command=canvas.yview)
        scroll.pack(side="right", fill="y")
        canvas.pack(side="left", fill="both", expand=True)
        canvas.configure(yscrollcommand=scroll.set)
        if sys.platform == "win32":
            def on_wheel(event):
                if str(event.widget).startswith(str(canvas)):
                    canvas.yview_scroll(-int(event.delta / 120), "units")
                    return "break"
            root.bind_all("<MouseWheel>", on_wheel, add="+")
        self.inputs = ttk.Frame(canvas, style="Panel.TFrame")
        canvas.create_window((0, 0), window=self.inputs, anchor="nw")
        self.inputs.bind("<Configure>", lambda _: canvas.configure(scrollregion=canvas.bbox("all")))
        center = ttk.Frame(main, padding=10, style="Panel.TFrame")
        main.add(center, weight=1)
        ttk.Label(center, text=tr('Chat em direto'), style="Heading.TLabel").pack(anchor="w", pady=(0, 9))
        self.alert_panel = tk.Frame(center, background="#302a21", highlightthickness=5)
        self.alert = tk.Label(self.alert_panel, background="#302a21", foreground="white",
                              font=("Helvetica", 25, "bold"), wraplength=500,
                              justify="left", padx=12, pady=14)
        self.alert.pack(side="left", fill="both", expand=True)
        self.mascot = tk.Label(self.alert_panel, background="#302a21", borderwidth=0)
        self.load_mascots()
        center.bind("<Configure>", lambda event: self.resize_alert(event.width))
        chat_scroll = ttk.Scrollbar(center)
        chat_scroll.pack(side="right", fill="y")
        self.chat = tk.Text(center, bg="#181916", fg="#f2eee4", state="disabled", wrap="word",
                            relief="flat", highlightthickness=1, highlightbackground="#45443c",
                            padx=12, pady=12, font=("Helvetica", 16),
                            yscrollcommand=chat_scroll.set)
        self.chat.pack(fill="both", expand=True)
        chat_scroll.configure(command=self.chat.yview)
        right = ttk.Frame(main, padding=10)
        right.configure(style="Panel.TFrame")
        main.add(right, weight=0)
        ttk.Label(right, text=tr('Alertas'), style="Heading.TLabel").pack(anchor="w", pady=(0, 7))
        ttk.Label(right, text=tr('Palavras e expressões')).pack(anchor="w")
        ttk.Label(right, text=tr('Uma por linha. Usa | para variantes.')).pack(anchor="w")
        self.keywords = tk.Text(right, width=27, height=10, padx=8, pady=8, **self.editor_colors)
        self.keywords.pack(fill="both", expand=True)
        self.keywords.bind("<<Modified>>", self.update_alert_terms)
        self.keywords.edit_modified(False)
        alert_controls = ttk.Frame(right, style="Panel.TFrame")
        alert_controls.pack(fill="x", pady=(5, 0))
        ttk.Button(alert_controls, text=tr('Testar alerta'), command=self.test_alert).pack(side="left")
        ttk.Button(alert_controls, text=tr('Confirmar'), command=self.acknowledge_alert).pack(side="left", padx=(5, 0))
        ttk.Checkbutton(right, text=tr('Animar anões nos alertas'), variable=self.animations).pack(anchor="w", pady=(5, 0))
        ttk.Label(right, text=tr('Vocabulário técnico para o reconhecimento\nUma expressão por linha. Edição em direto.')).pack(anchor="w", pady=(12, 0))
        self.vocab = tk.Text(right, width=27, height=6, padx=8, pady=8, **self.editor_colors)
        self.vocab.pack(fill="x")
        self.vocab.insert("1.0", "\n".join(LIVE_SOUND_TERMS))
        self.vocab.bind("<<Modified>>", self.update_vocab_terms)
        self.update_vocab_terms()
        self.refresh()
        self.restore_session()
        self.restore_settings()
        self.session_baseline = tuple(self.history)
        self.root.protocol("WM_DELETE_WINDOW", self.request_exit)
        if sys.platform == "darwin":
            self.root.createcommand("::tk::mac::Quit", self.request_exit)
        self.tick()
        ttk.Label(footer, text="Developed by Rosas", style="Muted.TLabel").pack(side="right")
        self.root.after(1500, self.check_update)

    def load_mascots(self):
        for name, image_data in MASCOTS:
            self.mascots.append((name, tk.PhotoImage(data=image_data)))

    def resize_alert(self, width):
        reserved = 151 if self.mascot.winfo_manager() else 0
        self.alert.configure(wraplength=max(120, width - reserved - 42))

    def show_mascot(self):
        self.mascot.place_forget()
        choices = [item for item in self.mascots if item is not self.last_mascot]
        if self.animations.get() and choices:
            self.last_mascot = random.choice(choices)
            self.mascot.configure(image=self.last_mascot[1])
            self.mascot.place(relx=1, rely=.5, x=-14, anchor="e")
            self.alert.configure(padx=12)
            self.alert.pack_configure(padx=(0, 145), ipady=28)
        else:
            self.alert.pack_configure(padx=0, ipady=0)
        self.resize_alert(self.alert_panel.master.winfo_width())

    def animate_mascot(self, elapsed):
        if not self.animations.get():
            if self.mascot.winfo_manager():
                self.mascot.place_forget()
                self.alert.pack_configure(padx=0, ipady=0)
                self.resize_alert(self.alert_panel.master.winfo_width())
            return
        if not self.mascot.winfo_manager():
            return
        name = self.last_mascot[0]
        if name == "case":
            x = -int(31 - 17 * math.sin(elapsed * 2.4))
            y = int(3 * math.sin(elapsed * 14))
        elif name == "danca":
            x = -int(14 + 8 * math.sin(elapsed * 9))
            y = -int(abs(10 * math.sin(elapsed * 12)))
        else:
            x = -14
            y = int(4 * math.sin(elapsed * 9))
        self.mascot.place_configure(x=x, y=y)

    def apply_theme(self):
        style = ttk.Style(self.root)
        style.theme_use("clam")
        style.configure(".", background="#22231f", foreground="#f2eee4",
                        fieldbackground="#181916", bordercolor="#45443c",
                        lightcolor="#45443c", darkcolor="#302a21",
                        troughcolor="#181916", insertcolor="#f2eee4",
                        selectbackground="#544633", selectforeground="#ffffff")
        style.configure("TFrame", background="#151614")
        style.configure("Panel.TFrame", background="#22231f")
        style.configure("Brand.TLabel", background="#22231f", foreground="#edcd92", font=("Helvetica", 10, "bold"))
        style.configure("Heading.TLabel", background="#22231f", foreground="#f2eee4", font=("Helvetica", 16, "bold"))
        style.configure("Muted.TLabel", background="#22231f", foreground="#c1bdb1", font=("Helvetica", 9, "bold"))
        style.configure("TButton", padding=(9, 6), borderwidth=1)
        style.configure("Treeview", background="#181916", fieldbackground="#181916", foreground="#f2eee4", rowheight=27)
        style.configure("Treeview.Heading", background="#2c2d27", foreground="#edcd92", padding=(7, 5))
        style.map("Treeview", background=[("selected", "#544633")], foreground=[("selected", "#fff4dd")])
        style.configure("Accent.TButton", background="#493b28", foreground="#f9dfa6", bordercolor="#d9b879")
        style.configure("Signal.Horizontal.TProgressbar", background="#9ce6b3")
        style.configure("Clip.Horizontal.TProgressbar", background="#f28a78")
        style.map("TButton", background=[("active", "#37372f")])
        style.map("Accent.TButton", background=[("active", "#554632"), ("disabled", "#45443c")])
        style.map("TCombobox", fieldbackground=[("readonly", "#22231f")],
                  foreground=[("readonly", "#f2eee4")])
        self.root.option_add("*TCombobox*Listbox.background", "#22231f")
        self.root.option_add("*TCombobox*Listbox.foreground", "#f2eee4")
        self.editor_colors = dict(background="#181916", foreground="#f2eee4",
                                  insertbackground="#edcd92", selectbackground="#544633",
                                  highlightbackground="#45443c", highlightcolor="#edcd92",
                                  relief="flat", highlightthickness=1)

    def refresh(self):
        if self.routing_locked.get():
            self.status.set(tr('Desbloqueia o patch antes de atualizar as entradas.'))
            return
        try:
            sd._terminate()
            sd._initialize()
            sources = sd.query_devices()
        except sd.PortAudioError as error:
            self.status.set(tr('Erro ao atualizar entradas: {}', error))
            return
        self.devices = {i: device for i, device in enumerate(sources) if device["max_input_channels"]}
        apis = sd.query_hostapis()
        self.input_options = {
            (f'{apis[device["hostapi"]]["name"]} · ' if sys.platform == "win32" else "") + f'{device["name"]} [{i}] · Entrada {port + 1}': (i, port)
            for i, device in self.devices.items()
            for port in range(device["max_input_channels"])
        }
        if not self.channels:
            default_device = sd.default.device[0]
            default = next((name for name, route in self.input_options.items()
                            if route == (default_device, 0)), next(iter(self.input_options), ""))
            self.configure_channels(default)
        for selector in self.channel_selectors:
            selector.configure(values=list(self.input_options))
            selector.set(self.resolve_input(selector.get()))
        self.update_active_channels()
        self.status.set(tr('Escolhe as entradas e carrega em Iniciar.') if self.input_options
                        else tr('Nenhuma entrada de áudio disponível.'))

    def configure_channels(self, default):
        self.channel_selectors = []
        colors = ("#80caff", "#7ee2a3", "#ffae6d", "#d4a7ff", "#ff96b0", "#ffe27a",
                  "#69e1de", "#b9dc78", "#f7baff", "#9aaeff", "#fa777e", "#8ce1bc",
                  "#f9cf9f", "#75a4f5", "#e7a5a5", "#a9f3f7", "#efa4d5", "#cfc6fb",
                  "#ffd1e1", "#c1cdf3", "#dfc080", "#84b5a8", "#f89db5", "#bedbff")
        for idx in range(24):
            enabled = tk.BooleanVar(value=idx == 0 and bool(default))
            name = tk.StringVar(value="Técnico de Monitores" if idx == 0 else f"Canal {idx+1}")
            color = tk.StringVar(value=colors[idx])
            card = tk.Frame(self.inputs, background="#22231f", highlightthickness=1,
                            highlightbackground="#45443c")
            card.pack(fill="x", padx=(0, 7), pady=(0, 6))
            row = ttk.Frame(card, padding=(7, 7), style="Panel.TFrame")
            row.pack(fill="x")
            row.columnconfigure(1, weight=1)
            self.channel_cards.append(card)
            ttk.Label(row, text=f"{idx+1:02d}", style="Brand.TLabel").grid(row=0, column=0, padx=(0, 5))
            ttk.Entry(row, textvariable=name, width=20).grid(row=0, column=1, sticky="ew")
            button = tk.Button(row, text="●", foreground=color.get(), background="#22231f")
            button.configure(command=lambda c=color, b=button: self.pick_color(c, b))
            button.grid(row=0, column=2, padx=4)
            control = ttk.Button(row, width=8, command=lambda index=idx: self.toggle_channel(index))
            control.grid(row=0, column=3)
            selector = ttk.Combobox(row, state="readonly", width=32, values=list(self.input_options))
            selector.grid(row=1, column=1, columnspan=3, sticky="ew", pady=(3, 2))
            selector.bind("<<ComboboxSelected>>", lambda _, index=idx: self.assign_channel(index))
            if idx == 0:
                selector.set(default)
            self.channels.append((enabled, name, color))
            self.channel_buttons.append(control)
            self.channel_color_buttons.append(button)
            self.channel_selectors.append(selector)
            meter = ttk.Progressbar(row, maximum=60, style="Signal.Horizontal.TProgressbar")
            meter.grid(row=2, column=1, columnspan=2, sticky="ew", pady=(2, 1))
            level = ttk.Label(row, text="—", width=8, anchor="e")
            level.grid(row=2, column=3, sticky="e")
            self.meters.append((meter, level))

    def assign_channel(self, index):
        self.matrix_undo = None
        self.channels[index][0].set(True)
        self.update_active_channels()

    def toggle_channel(self, index):
        if self.routing_locked.get():
            return
        enabled, _, _ = self.channels[index]
        if not enabled.get() and not self.channel_selectors[index].get():
            self.channel_selectors[index].focus_set()
            self.status.set(tr('Escolhe primeiro a entrada de som deste canal.'))
            return
        self.matrix_undo = None
        enabled.set(not enabled.get())
        self.update_active_channels()

    def update_active_channels(self):
        selected = []
        for index, ((enabled, _, _), button) in enumerate(zip(self.channels, self.channel_buttons)):
            route = self.input_options.get(self.channel_selectors[index].get())
            active = enabled.get() and route is not None
            border = "#bc9e67" if active else "#45443c"
            self.channel_cards[index].configure(highlightbackground=border, highlightcolor=border)
            button.configure(text=tr('Retirar') if active else tr('Adicionar'),
                             style="Accent.TButton" if active else "TButton",
                             state="disabled" if self.routing_locked.get() else "normal")
            if active:
                selected.append((index, *route))
        self.active_routes = tuple(selected)
        self.channel_count.set(tr('{} de 24 canais ativos', len(selected)))
        self.update_matrix()

    def open_matrix(self):
        if self.matrix_window is not None and self.matrix_window.winfo_exists():
            self.matrix_window.lift()
            self.update_matrix()
            return
        window = tk.Toplevel(self.root)
        self.matrix_window = window
        window.title(tr('Team Duck SHOUT · Matriz de escuta'))
        window.geometry("1060x580")
        window.minsize(630, 350)
        frame = ttk.Frame(window, padding=12)
        frame.pack(fill="both", expand=True)
        ttk.Label(frame, text=tr('Matriz de escuta'), style="Brand.TLabel",
                  font=("Helvetica", 20, "bold")).pack(anchor="w")
        ttk.Label(frame, text=tr('Seleciona uma entrada e clica no canal de transcrição que queres ligar.')).pack(anchor="w", pady=(5, 8))
        actions = ttk.Frame(frame)
        actions.pack(fill="x", pady=(0, 8))
        ttk.Checkbutton(actions, text=tr('Bloquear encaminhamento'), variable=self.routing_locked,
                        command=self.apply_routing_lock).pack(side="left")
        ttk.Button(actions, text=tr('Desfazer ligação'), command=self.undo_matrix_route).pack(side="left", padx=8)
        ttk.Button(actions, text=tr('Registo de ligações'), command=self.open_matrix_log).pack(side="left")
        controls = ttk.Frame(frame)
        controls.pack(fill="x", pady=(0, 8))
        ttk.Label(controls, text=tr('Filtrar entradas')).pack(side="left")
        self.matrix_filter = tk.StringVar()
        ttk.Entry(controls, textvariable=self.matrix_filter, width=17).pack(side="left", padx=(5, 10))
        self.matrix_group = tk.StringVar(value=tr('Todas'))
        self.group_selector=ttk.Combobox(controls, textvariable=self.matrix_group, state="readonly", width=11,
                     values=(tr('Todas'), "Dante", "NDI", tr('Outras')))
        self.group_selector.pack(side="left", padx=(0, 8))
        self.matrix_connected = tk.BooleanVar(value=False)
        ttk.Checkbutton(controls, text=tr('Em uso'), variable=self.matrix_connected,
                        command=self.update_matrix).pack(side="left", padx=(0, 12))
        ttk.Label(controls, text=tr('Nome da entrada selecionada')).pack(side="left")
        self.matrix_label = tk.StringVar()
        ttk.Entry(controls, textvariable=self.matrix_label, width=22).pack(side="left", padx=5)
        ttk.Button(controls, text=tr('Aplicar nome'), command=self.rename_matrix_source).pack(side="left")
        table = ttk.Frame(frame)
        table.pack(fill="both", expand=True)
        columns = tuple(f"channel-{idx}" for idx in range(len(self.channels)))
        self.matrix_table = ttk.Treeview(table, columns=columns, selectmode="browse")
        self.matrix_table.heading("#0", text=tr('Entrada / Intercom'))
        self.matrix_table.column("#0", width=290, minwidth=170, stretch=False)
        for column in columns:
            self.matrix_table.column(column, width=115, minwidth=85, anchor="center", stretch=False)
        self.matrix_table.grid(row=0, column=0, sticky="nsew")
        table.grid_columnconfigure(0, weight=1)
        table.grid_rowconfigure(0, weight=1)
        ybar = ttk.Scrollbar(table, orient="vertical", command=self.matrix_table.yview)
        xbar = ttk.Scrollbar(table, orient="horizontal", command=self.matrix_table.xview)
        ybar.grid(row=0, column=1, sticky="ns")
        xbar.grid(row=1, column=0, sticky="ew")
        self.matrix_table.configure(yscrollcommand=ybar.set, xscrollcommand=xbar.set)
        self.matrix_table.bind("<ButtonRelease-1>", self.matrix_click)
        self.matrix_table.bind("<<TreeviewSelect>>", self.show_matrix_source_name)
        self.matrix_sources = {}
        self.matrix_filter.trace_add("write", lambda *_: self.update_matrix())
        self.matrix_group.trace_add("write", lambda *_: self.update_matrix())
        self.matrix_detail = tk.StringVar(value=tr('Seleciona uma entrada para veres os destinos.'))
        ttk.Label(frame, textvariable=self.matrix_detail, wraplength=950).pack(anchor="w", pady=(8, 0))
        ttk.Label(frame, text=tr('● Ativo    ○ Atribuído e retirado    · Sem ligação')).pack(anchor="w", pady=(5, 0))
        self.update_matrix()

    def update_matrix(self):
        if self.matrix_window is None or not self.matrix_window.winfo_exists():
            return
        table = self.matrix_table
        current = table.selection()
        selected_source = self.matrix_sources.get(current[0]) if current else None
        yview = table.yview()[0]
        xview = table.xview()[0]
        table.delete(*table.get_children())
        self.matrix_sources = {}
        assignments = [(selector.get(), channel[0].get())
                       for selector, channel in zip(self.channel_selectors, self.channels)]
        for idx, (_, name, _) in enumerate(self.channels):
            title = name.get().strip()
            table.heading(f"channel-{idx}", text=f"{idx + 1:02d} {title}" if title else f"{idx + 1:02d}")
        needle = self.matrix_filter.get().casefold().strip()
        group_filter = self.matrix_group.get()
        for source in self.input_options:
            source_name = source.casefold()
            group = "Dante" if "dante" in source_name else "NDI" if re.search(r"\bndi\b", source_name) else tr('Outras')
            if group_filter != tr('Todas') and group_filter != group:
                continue
            if self.matrix_connected.get() and not any(candidate == source and active for candidate, active in assignments):
                continue
            alias = self.source_labels.get(source, "")
            if needle not in f"{alias} {source}".casefold():
                continue
            row = table.insert("", "end", text=f"{alias} — {source}" if alias else source,
                               values=[("●" if active else "○") if candidate == source else "·"
                                       for candidate, active in assignments])
            self.matrix_sources[row] = source
            if source == selected_source:
                table.selection_set(row)
        table.yview_moveto(yview)
        table.xview_moveto(xview)
        self.show_matrix_source_name(None)

    def show_matrix_source_name(self, _event):
        rows = self.matrix_table.selection()
        source = self.matrix_sources.get(rows[0]) if rows else None
        self.matrix_label.set(self.source_labels.get(source, ""))
        if source is None:
            self.matrix_detail.set(tr('Seleciona uma entrada para veres os destinos.'))
            return
        destinations = [f"{i+1:02d} {name.get().strip()}" for i, (enabled, name, _) in enumerate(self.channels)
                        if enabled.get() and self.channel_selectors[i].get() == source]
        label = self.source_labels.get(source) or source
        self.matrix_detail.set(f"{label} → " + (", ".join(destinations) if destinations else tr('Sem destino ativo')))

    def rename_matrix_source(self):
        rows = self.matrix_table.selection()
        source = self.matrix_sources.get(rows[0]) if rows else None
        if source is None:
            return
        name = self.matrix_label.get().strip()
        if name:
            self.source_labels[source] = name
        else:
            self.source_labels.pop(source, None)
        self.update_matrix()

    def matrix_click(self, event):
        table = self.matrix_table
        row = table.identify_row(event.y)
        if table.identify_region(event.x, event.y) != "cell" or row not in self.matrix_sources:
            return
        idx = int(table.identify_column(event.x)[1:]) - 1
        self.set_matrix_route(self.matrix_sources[row], idx)

    def set_matrix_route(self, source, idx):
        if self.routing_locked.get() or source not in self.input_options or not 0 <= idx < len(self.channels):
            return
        selector = self.channel_selectors[idx]
        enabled = self.channels[idx][0]
        previous = (selector.get(), enabled.get())
        if previous == (source, True):
            enabled.set(False)
        else:
            selector.set(source)
            enabled.set(True)
        self.matrix_undo = (idx, previous, (selector.get(), enabled.get()))
        self.log_matrix_route(idx, source, tr('Ligação ativada') if enabled.get() else tr('Ligação retirada'))
        self.update_active_channels()

    def apply_routing_lock(self):
        locked = self.routing_locked.get()
        for selector in self.channel_selectors:
            selector.configure(state="disabled" if locked else "readonly")
        self.update_active_channels()
        self.status.set(tr('Encaminhamento bloqueado.') if locked else tr('Encaminhamento desbloqueado.'))

    def undo_matrix_route(self):
        if self.routing_locked.get() or self.matrix_undo is None:
            return
        idx, previous, current = self.matrix_undo
        self.matrix_undo = None
        selector = self.channel_selectors[idx]
        enabled = self.channels[idx][0]
        if (selector.get(), enabled.get()) != current or previous[0] and previous[0] not in self.input_options:
            self.status.set(tr('A ligação anterior já não está disponível para desfazer.'))
            return
        selector.set(previous[0])
        enabled.set(previous[1])
        self.log_matrix_route(idx, previous[0], tr('Alteração desfeita'))
        self.update_active_channels()

    def log_matrix_route(self, idx, source, action):
        channel = self.channels[idx][1].get().strip() or f"Canal {idx+1:02d}"
        clock = dt.datetime.now().strftime("%H:%M:%S")
        self.matrix_events.append(f"{clock}  {action}  {self.source_labels.get(source, source) or 'Sem entrada'} → {channel}")

    def open_matrix_log(self):
        window = tk.Toplevel(self.matrix_window)
        window.title(tr('Team Duck SHOUT · Registo de ligações'))
        window.geometry("760x330")
        display = tk.Text(window, wrap="word", padx=12, pady=12, **self.editor_colors)
        scroll = ttk.Scrollbar(window, command=display.yview)
        scroll.pack(side="right", fill="y")
        display.configure(yscrollcommand=scroll.set)
        display.pack(fill="both", expand=True)
        display.insert("1.0", "\n".join(self.matrix_events) or tr('Ainda não há alterações nesta sessão.'))
        display.configure(state="disabled")
        display.see("end")

    def pick_color(self, color, button):
        _, chosen = colorchooser.askcolor(color.get(), parent=self.root)
        if chosen:
            color.set(chosen)
            button.configure(foreground=chosen)

    def toggle(self):
        if self.stop_event:
            self.stop_event.set()
            self.start_button.configure(state="disabled")
            self.status.set(tr('A fechar a captação e a transcrever as últimas frases…'))
            return
        if not self.active_routes:
            messagebox.showinfo("Team Duck SHOUT", tr('Ativa pelo menos um canal.'))
            return
        self.stop_event = threading.Event()
        self.start_button.configure(text=tr('Parar'))
        self.refresh_button.configure(state="disabled")
        self.speech.configure(state="disabled")
        self.spoken_code=lang.LANGS[self.speech.current()]
        self.model_selector.configure(state="disabled")
        model_name = RECOGNITION_MODELS[self.model_keys[self.model_selector.current()]]
        self.status.set(tr('A preparar {}. O primeiro arranque descarrega o modelo.', self.model_selector.get()))
        threading.Thread(target=self.capture, args=(self.stop_event, model_name), daemon=True).start()

    def capture(self, stop, model_name):
        packets = queue.Queue(maxsize=250)
        channels = range(len(self.channels))
        rates = {}
        streams = {}
        last_audio = {}
        next_retry = {}
        reported_errors = set()
        last_queue_warning = 0
        configured_routes = {}
        phrases = {idx: [] for idx in channels}
        silence = {idx: 0 for idx in channels}
        started = {idx: 0 for idx in channels}
        preroll = {idx: deque(maxlen=3) for idx in channels}
        jobs = queue.Queue(maxsize=96)

        def make_callback(device, rate):
            def callback(audio, frames, timing, status):
                nonlocal last_queue_warning
                now = time.monotonic()
                last_audio[device] = now
                active = [(idx, port) for idx, source, port in self.active_routes
                          if source == device and port < audio.shape[1]]
                if not active:
                    return
                try:
                    columns = [port for _, port in active]
                    packets.put_nowait((self.generation, device, rate, active,
                                        audio[:, columns].copy(), time.time()))
                except queue.Full:
                    if now - last_queue_warning >= 3:
                        last_queue_warning = now
                        self.events.put(("status", tr('A captação perdeu áudio. Reduz os canais ativos ou escolhe Small.')))
            return callback

        def send(idx, generation):
            if len(phrases[idx]) >= 3:
                try:
                    jobs.put_nowait((generation, idx, started[idx], rates[idx], np.concatenate(phrases[idx])))
                except queue.Full:
                    self.events.put(("status", tr('Transcrição sobrecarregada. Algumas frases perderam-se.')))
            phrases[idx].clear()
            silence[idx] = 0
            preroll[idx].clear()

        def close_input(stream):
            try:
                stream.close()
            except sd.PortAudioError:
                pass

        def decode():
            while True:
                job = jobs.get()
                if job is None:
                    return
                generation, idx, timestamp, rate, audio = job
                if generation != self.generation:
                    continue
                try:
                    factor = math.gcd(rate, 16000)
                    pcm = resample_poly(audio, 16000 // factor, rate // factor).astype(np.float32)
                    pcm -= float(np.mean(pcm))
                    peak = float(np.max(np.abs(pcm)))
                    if 0 < peak < .65:
                        pcm *= min(.65 / peak, 12)
                    options = dict(language=self.spoken_code, translate=False, no_context=True)
                    terms = tuple(dict.fromkeys((*self.alert_terms, *reversed(self.vocab_terms))))
                    prompt = ", ".join(terms)[:400].strip(", ")
                    if prompt:
                        options["initial_prompt"] = f"{lang.PROMPTS[self.spoken_code]}: {prompt}."
                    segments = self.model.transcribe(pcm, **options)
                    sentence = " ".join(segment.text.strip() for segment in segments).strip()
                    if sentence:
                        self.events.put(("line", generation, idx, timestamp, sentence))
                except Exception as error:
                    self.events.put(("status", tr('Erro de transcrição: {}', error)))

        decoder = None
        generation = self.generation
        try:
            if self.model_name != model_name:
                self.model = None
                self.model_name = None
                threads = min(8, max(2, (os.cpu_count() or 4) - 1))
                self.model = Model(model_name, n_threads=threads, params_sampling_strategy=1,
                                   print_progress=False, print_realtime=False, print_timestamps=False)
                self.model_name = model_name
            if stop.is_set():
                return
            decoder = threading.Thread(target=decode, daemon=True)
            decoder.start()
            self.events.put(("status", tr('Captação em curso. Podes mudar a entrada de cada canal.')))
            while not stop.is_set():
                desired = {idx: (device, port) for idx, device, port in self.active_routes}
                if generation != self.generation:
                    generation = self.generation
                    for idx in channels:
                        phrases[idx].clear()
                        silence[idx] = 0
                        preroll[idx].clear()
                for idx, route in configured_routes.items():
                    if desired.get(idx) != route:
                        send(idx, generation)
                configured_routes = desired
                requested_devices = {device for device, _ in desired.values()}
                now = time.monotonic()
                for device in streams.keys() - requested_devices:
                    close_input(streams.pop(device))
                reported_errors.intersection_update(requested_devices)
                for device, stream in tuple(streams.items()):
                    if stream.active and now - last_audio.get(device, now) < 3:
                        continue
                    close_input(streams.pop(device))
                    for idx, (source, _) in desired.items():
                        if source == device:
                            send(idx, generation)
                    reported_errors.add(device)
                    next_retry[device] = now + 2
                    self.events.put(("status", tr('Sem ligação a {}. A tentar recuperar.', self.devices[device]['name'])))
                for device in requested_devices - streams.keys():
                    if now < next_retry.get(device, 0):
                        continue
                    info = self.devices[device]
                    stream = None
                    try:
                        current = sd.query_devices(device)
                        if current["name"] != info["name"] or current["max_input_channels"] != info["max_input_channels"]:
                            raise sd.PortAudioError(tr('O dispositivo mudou de posição. Atualiza as entradas.'))
                        rate = round(current["default_samplerate"])
                        stream = sd.InputStream(device=device, channels=info["max_input_channels"],
                                                samplerate=rate, blocksize=round(rate * .08),
                                                dtype="float32", callback=make_callback(device, rate))
                        last_audio[device] = time.monotonic()
                        stream.start()
                        streams[device] = stream
                        next_retry.pop(device, None)
                        if device in reported_errors:
                            reported_errors.discard(device)
                            self.events.put(("status", tr('Entrada recuperada: {}.', info['name'])))
                    except sd.PortAudioError as error:
                        if stream is not None:
                            close_input(stream)
                        next_retry[device] = now + 3
                        if device not in reported_errors:
                            reported_errors.add(device)
                            self.events.put(("status", tr('Entrada indisponível: {}. A tentar recuperar. {}', info['name'], error)))
                try:
                    packet_generation, device, rate, active, audio, timestamp = packets.get(timeout=.12)
                except queue.Empty:
                    continue
                if packet_generation != generation:
                    continue
                for column, (idx, port) in enumerate(active):
                    if desired.get(idx) != (device, port):
                        continue
                    rates[idx] = rate
                    samples = audio[:, column]
                    self.levels[idx] = (time.monotonic(), float(np.max(np.abs(samples))))
                    voiced = np.sqrt(np.mean(samples * samples)) >= .003
                    if not voiced and not phrases[idx]:
                        preroll[idx].append(samples)
                        continue
                    if voiced and not phrases[idx]:
                        started[idx] = timestamp
                        phrases[idx].extend(preroll[idx])
                        preroll[idx].clear()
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
            for stream in streams.values():
                close_input(stream)
            if decoder:
                jobs.put(None)
                decoder.join()
            self.events.put(("stopped",))

    def update_alert_terms(self, _=None):
        if not self.keywords.edit_modified():
            return
        self.keywords.edit_modified(False)
        content = self.keywords.get("1.0", "end")
        self.alert_terms = tuple(term.strip() for term in re.split(r"[,;|\n]+", content) if words(term))

    def update_vocab_terms(self, _=None):
        if not self.vocab.edit_modified():
            return
        self.vocab.edit_modified(False)
        content = self.vocab.get("1.0", "end")
        self.vocab_terms = tuple(term.strip() for term in re.split(r"[,;\n]+", content) if words(term))

    def acknowledge_alert(self):
        self.alert_until = 0
        self.alert_panel.pack_forget()

    def test_alert(self):
        if not self.alert_terms:
            messagebox.showinfo("Team Duck SHOUT", tr('Escreve pelo menos uma palavra de alerta.'))
            return
        self.remote.add(dt.datetime.now().strftime("%H:%M:%S"), -1, tr('Teste de alerta'), "#edcd92", self.alert_terms[0], True)
        self.pending.insert(0, (tr('Teste de alerta'), "#edcd92", self.alert_terms[0]))
        self.alert_until = 0

    def append_chat(self, timestamp, label, color, sentence, channel=-1, alarm=False):
        clock = dt.datetime.fromtimestamp(timestamp).strftime("%H:%M:%S")
        self.remote.add(clock, channel, label, color, sentence, alarm)
        self.history.append((clock, label, sentence))
        self.render_chat(clock, label, color, sentence)

    def render_chat(self, clock, label, color, sentence):
        follow = self.chat.yview()[1] >= .98
        self.chat.configure(state="normal")
        self.chat.tag_configure(color, foreground=color)
        self.chat.insert("end", f"{clock}  {label}\n", color)
        self.chat.insert("end", f"{sentence}\n\n")
        self.chat.configure(state="disabled")
        if follow:
            self.chat.see("end")

    def open_gpi(self):
        if self.gpi_window is not None and self.gpi_window.winfo_exists():
            self.gpi_window.lift()
            return
        window = tk.Toplevel(self.root)
        self.gpi_window = window
        window.title(tr('Team Duck SHOUT · GPI / Sinais'))
        window.geometry("860x490")
        window.minsize(630, 400)
        window.protocol("WM_DELETE_WINDOW", self.close_gpi)
        frame = ttk.Frame(window, padding=12)
        frame.pack(fill="both", expand=True)
        network = ttk.Frame(frame)
        network.pack(fill="x", pady=(0, 10))
        ttk.Label(network, text=tr('Porta OSC / UDP')).pack(side="left")
        self.gpi_port_input = tk.StringVar(value=str(self.gpi_port))
        ttk.Entry(network, textvariable=self.gpi_port_input, width=7).pack(side="left", padx=6)
        self.gpi_receive_button = ttk.Button(network, command=self.toggle_gpi)
        self.gpi_receive_button.pack(side="left")
        self.gpi_status = tk.StringVar()
        ttk.Label(network, textvariable=self.gpi_status).pack(side="left", padx=10)
        riedel = ttk.Frame(frame)
        riedel.pack(fill="x", pady=(0, 10))
        ttk.Label(riedel, text="Riedel RRCS").pack(side="left")
        host, port, callback = self.rrcs_settings
        self.rrcs_fields = (tk.StringVar(value=host), tk.StringVar(value=str(port)),
                            tk.StringVar(value=str(callback)))
        for caption, variable, width in zip((tr('IP servidor'), tr('TCP servidor'), tr('TCP do Mac')), self.rrcs_fields, (13, 6, 6)):
            ttk.Label(riedel, text=caption).pack(side="left", padx=(7, 2))
            ttk.Entry(riedel, textvariable=variable, width=width).pack(side="left")
        self.rrcs_button = ttk.Button(riedel, command=self.toggle_rrcs)
        self.rrcs_button.pack(side="left", padx=6)
        self.rrcs_status = tk.StringVar(value=tr('Ligado') if self.rrcs_connected else tr('Desligado'))
        ttk.Label(riedel, textvariable=self.rrcs_status).pack(side="left")
        self.refresh_rrcs_button()
        fields = ttk.Frame(frame)
        fields.pack(fill="x", pady=(0, 8))
        self.gpi_address = tk.StringVar(value="/shout/gpi/1")
        self.gpi_sender = tk.StringVar()
        self.gpi_message = tk.StringVar()
        self.gpi_channel = tk.StringVar()
        for row, (caption, variable) in enumerate((
            (tr('Endereço do sinal'), self.gpi_address), (tr('IP de origem (opcional)'), self.gpi_sender),
            (tr('Mensagem do alerta'), self.gpi_message),
        )):
            ttk.Label(fields, text=caption).grid(row=row, column=0, sticky="w", padx=(0, 6), pady=2)
            ttk.Entry(fields, textvariable=variable).grid(row=row, column=1, sticky="ew", pady=2)
        fields.columnconfigure(1, weight=1)
        ttk.Button(fields, text=tr('Aprender sinal'), command=self.learn_gpi).grid(row=0, column=2, padx=6)
        ttk.Label(fields, text=tr('Canal no chat')).grid(row=3, column=0, sticky="w", pady=2)
        destinations = [f"{i+1:02d} {name.get().strip()}" for i, (_, name, _) in enumerate(self.channels)]
        self.gpi_dest = ttk.Combobox(fields, textvariable=self.gpi_channel,
                                     values=destinations, state="readonly")
        self.gpi_dest.grid(row=3, column=1, sticky="ew", pady=2)
        self.gpi_dest.current(0)
        controls = ttk.Frame(frame)
        controls.pack(fill="x", pady=(0, 8))
        ttk.Button(controls, text=tr('Guardar regra'), command=self.save_gpi_rule).pack(side="left")
        ttk.Button(controls, text=tr('Testar'), command=self.test_gpi).pack(side="left", padx=6)
        ttk.Button(controls, text=tr('Retirar regra'), command=self.remove_gpi_rule).pack(side="left")
        table_frame = ttk.Frame(frame)
        table_frame.pack(fill="both", expand=True)
        self.gpi_table = ttk.Treeview(table_frame, show="headings", selectmode="browse",
                                      columns=("address", "sender", "channel", "message"))
        for key, title, width in (("address",tr('Endereço OSC'),160), ("sender",tr('Origem'),100),
                                  ("channel",tr('Canal'),120), ("message",tr('Mensagem'),260)):
            self.gpi_table.heading(key, text=title)
            self.gpi_table.column(key, width=width)
        scroll = ttk.Scrollbar(table_frame, command=self.gpi_table.yview)
        scroll.pack(side="right", fill="y")
        self.gpi_table.configure(yscrollcommand=scroll.set)
        self.gpi_table.pack(fill="both", expand=True)
        self.gpi_table.bind("<<TreeviewSelect>>", self.edit_gpi_rule)
        self.refresh_gpi_ui()

    def close_gpi(self):
        self.gpi_learning = False
        self.gpi_window.destroy()
        self.gpi_window = None

    def refresh_gpi_ui(self):
        if self.gpi_window is None:
            return
        listening = self.gpi.socket is not None
        self.gpi_receive_button.configure(text=tr('Parar receção') if listening else tr('Iniciar receção'))
        self.gpi_status.set(tr('À escuta na porta {}', self.gpi_port) if listening else tr('Receção parada'))
        self.gpi_table.delete(*self.gpi_table.get_children())
        for address, (idx, message, sender) in self.gpi_rules.items():
            name = self.channels[idx][1].get().strip()
            self.gpi_table.insert("", "end", iid=address, values=(address, sender or tr('Qualquer IP'),
                                                                  f"{idx+1:02d} {name}", message))

    def toggle_gpi(self):
        if self.gpi.socket is not None:
            self.gpi.stop()
            self.gpi_learning = False
        else:
            try:
                port = int(self.gpi_port_input.get())
                if not 1024 <= port <= 65535:
                    raise ValueError(tr('A porta tem de estar entre 1024 e 65535.'))
                self.gpi.start(port)
                self.gpi_port = port
            except (ValueError, OSError) as error:
                messagebox.showerror(tr('Receção OSC'), str(error), parent=self.gpi_window)
                return
        self.refresh_gpi_ui()

    def learn_gpi(self):
        if self.gpi.socket is None and not self.rrcs_connected:
            self.toggle_gpi()
        if self.gpi.socket is not None or self.rrcs_connected:
            self.gpi_learning = True
            self.gpi_status.set(tr('À espera de um sinal ativo…'))

    def read_gpi_rule(self):
        address = self.gpi_address.get().strip()
        message = self.gpi_message.get().strip()
        sender = self.gpi_sender.get().strip()
        idx = self.gpi_dest.current()
        if not ADDRESS.fullmatch(address) or not message or not 0 <= idx < len(self.channels):
            messagebox.showerror(tr('Regra GPI'), tr('Define um endereço OSC, um canal e uma mensagem.'),
                                 parent=self.gpi_window)
            return None
        try:
            if sender:
                sender = str(IPv4Address(sender))
        except ValueError:
            messagebox.showerror(tr('Regra GPI'), tr('Introduz um endereço IPv4 válido ou deixa o campo vazio.'),
                                 parent=self.gpi_window)
            return None
        return address, (idx, message, sender)

    def save_gpi_rule(self):
        entry = self.read_gpi_rule()
        if entry:
            address, rule = entry
            self.gpi_rules[address] = rule
            self.refresh_gpi_ui()

    def edit_gpi_rule(self, _event):
        selected = self.gpi_table.selection()
        if selected and selected[0] in self.gpi_rules:
            address = selected[0]
            idx, message, sender = self.gpi_rules[address]
            self.gpi_address.set(address)
            self.gpi_sender.set(sender)
            self.gpi_message.set(message)
            self.gpi_dest.current(idx)

    def remove_gpi_rule(self):
        selected = self.gpi_table.selection()
        if selected:
            self.gpi_rules.pop(selected[0], None)
            self.gpi.edges.pop(selected[0], None)
            self.refresh_gpi_ui()

    def test_gpi(self):
        entry = self.read_gpi_rule()
        if entry:
            self.emit_gpi(entry[1], test=True)

    def poll_gpi(self):
        try:
            for sender, address, high in self.gpi.poll():
                if not address.startswith("/rrcs/"):
                    self.process_gpi(sender, address, high)
        except OSError as error:
            self.gpi.stop()
            self.gpi_learning = False
            self.refresh_gpi_ui()
            self.status.set(tr('Receção OSC interrompida. {}', error))
        if self.rrcs_connected:
            for sender, address, high in self.rrcs.poll():
                self.process_gpi(sender, address, high)

    def process_gpi(self, sender, address, high):
        rule = self.gpi_rules.get(address)
        accepted = rule is not None and (not rule[2] or rule[2] == sender)
        rising = self.gpi.rising(address, high) if accepted else False
        if self.gpi_learning and high:
            self.gpi_learning = False
            self.gpi_address.set(address)
            self.gpi_sender.set(sender)
            self.gpi_status.set(tr('Sinal aprendido · {}', address))
        elif rising:
            self.emit_gpi(rule)

    def toggle_rrcs(self):
        if self.rrcs_busy:
            return
        connecting = not self.rrcs_connected
        if connecting:
            try:
                host, port, callback = (var.get().strip() for var in self.rrcs_fields)
                settings = (str(IPv4Address(host)), int(port), int(callback))
                if not 1 <= settings[1] <= 65535 or not 1024 <= settings[2] <= 65535:
                    raise ValueError(tr('Verifica as portas TCP do servidor e do Mac.'))
            except ValueError as error:
                messagebox.showerror("Riedel RRCS", str(error), parent=self.gpi_window)
                return
            self.rrcs_settings = settings
        self.rrcs_busy = True
        self.refresh_rrcs_button()
        threading.Thread(target=self.rrcs_worker, args=(connecting, self.rrcs_settings), daemon=True).start()

    def rrcs_worker(self, connecting, settings):
        try:
            if connecting:
                address, port = self.rrcs.start(*settings)
                result = f"Callback {address}:{port}"
            else:
                self.rrcs.stop()
                result = tr('Desligado')
            self.events.put(("rrcs", connecting, result))
        except Exception as error:
            self.events.put(("rrcs", False, f"RRCS: {error}"))

    def refresh_rrcs_button(self):
        if self.gpi_window is None:
            return
        self.rrcs_button.configure(text=tr('Desligar') if self.rrcs_connected else tr('Ligar'),
                                   state="disabled" if self.rrcs_busy else "normal")
        if self.rrcs_busy:
            self.rrcs_status.set(tr('A configurar…'))

    def emit_gpi(self, rule, test=False):
        idx, message, _ = rule
        _, name, color = self.channels[idx]
        label = f"{tr('Teste GPI') if test else 'GPI'} · {name.get().strip() or f'Canal {idx+1}'}"
        self.append_chat(time.time(), label, color.get(), message, idx, True)
        self.pending.append((label, color.get(), message))

    def check_update(self, manual=False):
        if self.prepared_update:
            if manual:
                self.ask_update()
            return
        if self.checking:
            self.manual_check |= manual
            return
        if self.stop_event is not None and not manual:
            self.root.after(60000, self.check_update)
            return
        self.checking = True
        self.manual_check = manual
        self.update_button.configure(text=tr('↻ A verificar…'))
        threading.Thread(target=self.download_update, daemon=True).start()

    def ask_update(self):
        version = self.prepared_update[3]
        self.install_on_exit = messagebox.askyesno(tr('Atualizar SHOUT'),
            tr('Versão instalada — {} (revisão {})\nRevisão disponível — {}\n\nInstalar ao fechar o SHOUT? Escolhe Não para manter a versão {}.', VERSION, BUILD, version, VERSION),
            default="no", parent=self.root)
        self.root.title(f"Team Duck SHOUT {VERSION}" + (f" · Instalar {version} ao sair" if self.install_on_exit else ""))
        self.update_button.configure(text=tr('↻ {} ao sair', version) if self.install_on_exit else tr('↻ Atualizar · {}', version))

    def download_update(self):
        try:
            self.events.put(("update", prepare_update(), ""))
        except Exception as error:
            self.events.put(("update", None, str(error) or type(error).__name__))

    def tick(self):
        self.poll_gpi()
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
                alarm = any(matches(sentence, term) for term in self.alert_terms)
                self.append_chat(timestamp, label, color.get(), sentence, idx, alarm)
                if alarm:
                    self.pending.append((label, color.get(), sentence))
            elif kind == "update":
                self.prepared_update, error = payload
                self.checking = False
                if self.prepared_update:
                    self.update_button.configure(text=tr('↻ Atualizar · {}', self.prepared_update[3]))
                    if self.manual_check:
                        self.ask_update()
                else:
                    self.update_button.configure(text=tr('↻ Atualizar'))
                    if self.manual_check:
                        if error:
                            messagebox.showerror(tr('Não foi possível atualizar'), error, parent=self.root)
                        else:
                            messagebox.showinfo("SHOUT", tr('Versão {} · Revisão {}\nO SHOUT está atualizado.', VERSION, BUILD), parent=self.root)
                    else:
                        self.root.after(6 * 60 * 60 * 1000, self.check_update)
            elif kind == "rrcs":
                self.rrcs_connected, detail = payload
                self.rrcs_busy = False
                for address in tuple(self.gpi.edges):
                    if address.startswith("/rrcs/"):
                        self.gpi.edges.pop(address)
                self.refresh_rrcs_button()
                if self.gpi_window is not None:
                    self.rrcs_status.set(detail)
                self.status.set(detail)
            elif kind in ("status", "error"):
                self.status.set(payload[0])
                if kind == "error":
                    messagebox.showerror(tr('Erro de áudio'), payload[0])
            elif kind == "stopped":
                self.stop_event = None
                self.start_button.configure(text=tr('Iniciar'), state="normal")
                self.refresh_button.configure(state="normal")
                self.speech.configure(state="readonly")
                self.model_selector.configure(state="readonly")
                self.status.set(tr('Captação parada.'))
                if self.exit_choice is not None:
                    self.finish_exit()
                    if self.exit_choice is not None:
                        return
        now = time.monotonic()
        self.update_meters(now)
        if now >= self.alert_until:
            if self.pending:
                label, color, sentence = self.pending.pop(0)
                self.alert.configure(text=f"{label}\n{sentence}", foreground=color)
                self.alert_panel.pack(before=self.chat, fill="x", pady=(0, 8))
                self.show_mascot()
                self.alert_started = now
                self.alert_until = now + 5
            else:
                self.alert_panel.pack_forget()
        if self.alert_until > now:
            border = "#edcd92" if int(now * 4) % 2 else "#67553b"
            self.alert_panel.configure(highlightbackground=border, highlightcolor=border)
            self.animate_mascot(now - self.alert_started)
        self.remote.publish(self.channels, self.stop_event is not None)
        self.root.after(70, self.tick)

    def update_meters(self, now):
        for index, (meter, label) in enumerate(self.meters):
            timestamp, peak = self.levels.get(index, (0, 0))
            active = self.channels[index][0].get() and self.channel_selectors[index].get()
            if now - timestamp > .22 or not active:
                peak = 0
            if peak >= .985:
                self.clip_until[index] = now + 1
            clipping = active and self.clip_until.get(index, 0) > now
            db = max(-60, 20 * math.log10(max(peak, .001)))
            meter.configure(value=db+60, style="Clip.Horizontal.TProgressbar" if clipping
                            else "Signal.Horizontal.TProgressbar")
            label.configure(text="CLIP" if clipping else f"{db:.0f} dBFS" if peak else "—")

    def settings_data(self):
        return {"patch": self.patch_data(), "animations": self.animations.get(),
                "locked": self.routing_locked.get()}

    @staticmethod
    def write_json(path, data):
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", delete=False,
                                             dir=path.parent) as output:
                temporary = Path(output.name)
                json.dump(data, output, ensure_ascii=False, indent=2)
            temporary.replace(path)
        finally:
            if temporary is not None and temporary.exists():
                temporary.unlink(missing_ok=True)

    def save_settings(self):
        data = self.settings_data()
        data.update(interface=lang.current, speech=lang.LANGS[self.speech.current()])
        signature = json.dumps(data, ensure_ascii=False, sort_keys=True)
        if signature != self.saved_settings:
            self.write_json(self.settings_path, data)
            self.saved_settings = signature

    def autosave(self):
        try:
            self.save_settings()
        except OSError as error:
            self.status.set(tr('Erro ao guardar definições: {}', error))
        self.root.after(2000, self.autosave)

    def restore_settings(self):
        self.settings_path = self.session_file.with_name("settings.json")
        self.saved_settings = None
        if self.settings_path.exists():
            try:
                data=json.loads(self.settings_path.read_text(encoding="utf-8"))
                self.apply_settings(data)
                if data.get("speech") in lang.LANGS:
                    self.speech.current(lang.LANGS.index(data["speech"]))
                lang.switch(self,data.get("interface","pt"))
            except (OSError, ValueError, TypeError) as error:
                self.status.set(tr('Erro ao recuperar definições: {}', error))
        self.root.after(2000, self.autosave)

    def apply_settings(self, data, keep_inputs=False):
        if not isinstance(data, dict):
            raise ValueError(tr('Preset inválido.'))
        patch = data.get("patch")
        if not isinstance(patch, dict) or patch.get("version") != 1:
            raise ValueError(tr('Formato de preset desconhecido.'))
        rows = patch.get("channels")
        if not isinstance(rows, list) or len(rows) != len(self.channels) or not all(isinstance(row, dict) for row in rows):
            raise ValueError(tr('Preset com canais inválidos.'))
        if keep_inputs:
            current = self.patch_data()
            patch = dict(patch, source_labels=current["source_labels"],
                         channels=[dict(row, input=old["input"], active=old["active"])
                                   for row, old in zip(rows, current["channels"])])
        self.apply_patch(patch)
        self.animations.set(data.get("animations") is not False)
        if not keep_inputs and self.routing_locked.get() != (data.get("locked") is True):
            self.routing_locked.set(data.get("locked") is True)
            self.apply_routing_lock()

    def save_preset(self):
        target = filedialog.asksaveasfilename(title=tr('Guardar preset'), defaultextension=".json",
            initialfile="SHOUT_Preset.json", filetypes=[("Preset SHOUT", "*.json")])
        if target:
            try:
                self.write_json(Path(target), self.settings_data())
                self.status.set(tr('Preset guardado · {}', Path(target).stem))
            except OSError as error:
                messagebox.showerror(tr('Erro ao guardar preset'), str(error))

    def load_preset(self):
        target = filedialog.askopenfilename(title=tr('Carregar preset'), filetypes=[("Preset SHOUT", "*.json")])
        if not target:
            return
        keep = self.routing_locked.get()
        if not keep:
            keep = messagebox.askyesnocancel(tr('Carregar preset'),
                tr('Manter as entradas e canais ativos atuais?\n\nSim — manter o patch atual.\nNão — usar as ligações do preset.'),
                parent=self.root)
            if keep is None:
                return
        try:
            data = json.loads(Path(target).read_text(encoding="utf-8"))
            self.apply_settings(data, keep)
            self.status.set(f"Preset · {Path(target).stem} · " + (tr('Patch atual mantido') if keep else self.status.get()))
        except (OSError, ValueError, TypeError) as error:
            messagebox.showerror(tr('Erro ao carregar preset'), str(error))

    def patch_data(self):
        return {
            "version": 1,
            "source_labels": self.source_labels,
            "gpi_port": self.gpi_port,
            "rrcs_settings": self.rrcs_settings,
            "gpi_rules": self.gpi_rules,
            "channels": [
                {"input": self.channel_selectors[i].get(), "name": name.get(),
                 "color": color.get(), "active": enabled.get()}
                for i, (enabled, name, color) in enumerate(self.channels)
            ],
            "alerts": self.keywords.get("1.0", "end-1c"),
            "vocabulary": self.vocab.get("1.0", "end-1c"),
        }
    def save_patch(self):
        target = filedialog.asksaveasfilename(defaultextension=".json",
            initialfile="SHOUT_Patch.json", filetypes=[("Patch SHOUT", "*.json")])
        if not target:
            return
        try:
            Path(target).write_text(json.dumps(self.patch_data(), ensure_ascii=False, indent=2), encoding="utf-8")
        except OSError as error:
            messagebox.showerror(tr('Erro ao guardar patch'), str(error))

    def load_patch(self):
        if self.routing_locked.get():
            self.status.set(tr('Desbloqueia o encaminhamento antes de abrir outro patch.'))
            return
        target = filedialog.askopenfilename(filetypes=[("Patch SHOUT", "*.json")])
        if not target:
            return
        try:
            patch = json.loads(Path(target).read_text(encoding="utf-8"))
            if not isinstance(patch, dict) or patch.get("version") != 1 or not isinstance(patch.get("channels"), list):
                raise ValueError(tr('Patch inválido.'))
            only = messagebox.askyesnocancel(tr('Abrir patch'), tr('Alterar apenas as ligações e os canais ativos?\n\nSim — manter definições.\nNão — abrir o patch completo.'), parent=self.root)
            if only is None:
                return
            if only:
                rows = patch["channels"]
                if not all(isinstance(row, dict) and isinstance(row.get("input", ""), str) for row in rows):
                    raise ValueError(tr('Ligações inválidas.'))
                for i, row in enumerate(rows[:len(self.channels)]):
                    source = self.resolve_input(row.get("input", ""))
                    self.channel_selectors[i].set(source)
                    self.channels[i][0].set(bool(source) and row.get("active") is True)
                self.matrix_undo = None
                self.update_active_channels()
                self.status.set(tr('Ligações do patch aplicadas.'))
            else:
                self.apply_patch(patch)
        except (OSError, ValueError) as error:
            messagebox.showerror(tr('Erro ao abrir patch'), str(error))
            return
    def resolve_input(self, source):
        if not source or source in self.input_options:
            return source
        def signature(key):
            return re.sub(r" \[\d+\] · Entrada ", " · Entrada ", key)
        matches = [key for key in self.input_options if signature(key) == signature(source)]
        return matches[0] if len(matches) == 1 else source

    def apply_patch(self, patch):
        if not isinstance(patch, dict) or patch.get("version") != 1:
            raise ValueError(tr('Formato de patch desconhecido.'))
        channels = patch.get("channels")
        if not isinstance(channels, list) or not all(isinstance(row, dict) for row in channels):
            raise ValueError(tr('O patch contém canais inválidos.'))
        self.gpi_learning = False
        self.gpi.edges.clear()
        port = patch.get("gpi_port", 9000)
        if self.gpi.socket is None:
            self.gpi_port = port if type(port) is int and 1024 <= port <= 65535 else 9000
            if self.gpi_window is not None:
                self.gpi_port_input.set(str(self.gpi_port))
        settings = patch.get("rrcs_settings", ["", 8193, 9010])
        if (not self.rrcs_connected and not self.rrcs_busy and isinstance(settings, list) and len(settings) == 3
                and isinstance(settings[0], str) and all(type(port) is int for port in settings[1:])):
            self.rrcs_settings = tuple(settings)
            if self.gpi_window is not None:
                for field, value in zip(self.rrcs_fields, settings):
                    field.set(str(value))
        self.gpi_rules = {}
        rules = patch.get("gpi_rules")
        if isinstance(rules, dict):
            for address, value in rules.items():
                if ADDRESS.fullmatch(address) and isinstance(value, list) and len(value) == 3:
                    idx, message, sender = value
                    if type(idx) is int and 0 <= idx < len(self.channels) and isinstance(message, str) and isinstance(sender, str):
                        self.gpi_rules[address] = (idx, message, sender)
        self.refresh_gpi_ui()
        self.matrix_undo = None
        labels = patch.get("source_labels")
        self.source_labels = {key: value for key, value in labels.items()
                              if isinstance(value, str)} if isinstance(labels, dict) else {}
        missing = 0
        for i, (enabled, name, color) in enumerate(self.channels):
            row = channels[i] if i < len(channels) else {}
            source = row.get("input", "")
            if not isinstance(source, str):
                source = ""
            source = self.resolve_input(source)
            missing += bool(source) and source not in self.input_options
            self.channel_selectors[i].set(source)
            enabled.set(row.get("active") is True and bool(source))
            name.set(str(row.get("name", f"Canal {i+1}")))
            swatch = row.get("color")
            if isinstance(swatch, str) and re.fullmatch(r"#[a-fA-F0-9]{6}", swatch):
                color.set(swatch)
                self.channel_color_buttons[i].configure(foreground=swatch)
        for widget, value, update in (
            (self.keywords, patch.get("alerts", ""), self.update_alert_terms),
            (self.vocab, patch.get("vocabulary", ""), self.update_vocab_terms),
        ):
            widget.delete("1.0", "end")
            widget.insert("1.0", str(value))
            widget.edit_modified(True)
            update()
        self.update_active_channels()
        self.status.set(tr('Patch aberto. Entradas indisponíveis: {}.', missing) if missing else tr('Patch aberto.'))

    def session_json(self):
        return json.dumps({
            "patch": self.patch_data(), "chat": self.history,
            "animations": self.animations.get(),
        }, ensure_ascii=False, sort_keys=True)

    def restore_session(self):
        try:
            session = json.loads(self.session_file.read_text(encoding="utf-8"))
            if not isinstance(session, dict) or not isinstance(session.get("chat"), list):
                raise ValueError(tr('Formato de sessão desconhecido.'))
            self.apply_patch(session.get("patch"))
        except FileNotFoundError:
            return
        except (OSError, ValueError):
            self.status.set(tr('Não foi possível recuperar a última sessão guardada.'))
            return
        if type(session.get("animations")) is bool:
            self.animations.set(session["animations"])
        colors = {name.get().strip(): color.get() for _, name, color in self.channels}
        for item in session["chat"]:
            if not isinstance(item, list) or len(item) != 3 or not all(isinstance(v, str) for v in item):
                continue
            clock, label, message = item
            self.history.append((clock, label, message))
            channel = label.split(" · ", 1)[-1] if label.startswith(("GPI · ", "Teste GPI · ")) else label
            self.render_chat(clock, label, colors.get(channel, "#edcd92"), message)
        self.status.set(tr('Última sessão guardada recuperada.'))

    def request_exit(self):
        if self.exit_choice is not None:
            return
        if self.close_dialog is not None:
            self.close_dialog.lift()
            return
        if self.stop_event is None and tuple(self.history) == self.session_baseline:
            self.begin_exit("discard")
            return
        dialog = tk.Toplevel(self.root)
        self.close_dialog = dialog
        dialog.title(tr('Fechar a SHOUT'))
        dialog.transient(self.root)
        dialog.grab_set()
        dialog.protocol("WM_DELETE_WINDOW", dialog.destroy)
        dialog.bind("<Destroy>", lambda event: setattr(self, "close_dialog", None) if event.widget is dialog else None)
        dialog.bind("<Escape>", lambda _: dialog.destroy())
        frame = ttk.Frame(dialog, padding=18, style="Panel.TFrame")
        frame.pack(fill="both", expand=True)
        ttk.Label(frame, text=tr('Guardar o chat antes de sair?'), style="Heading.TLabel").pack(anchor="w")
        ttk.Label(frame, text=tr('As definições e o patch são guardados automaticamente.'),
                  wraplength=430).pack(anchor="w", pady=(8, 15))
        for label, choice in ((tr('Cancelar'), None), (tr('Sair sem guardar o chat'), "discard"), (tr('Guardar e sair'), "save")):
            ttk.Button(frame, text=label, style="Accent.TButton" if choice == "save" else "TButton",
                       command=lambda selected=choice: self.confirm_exit(dialog, selected)).pack(side="right", padx=(6, 0))

    def confirm_exit(self, dialog, choice):
        dialog.destroy()
        if choice is not None:
            self.begin_exit(choice)

    def begin_exit(self, choice):
        self.exit_choice = choice
        if self.stop_event is None:
            self.finish_exit()
        else:
            self.stop_event.set()
            self.start_button.configure(state="disabled")
            self.status.set(tr('A terminar a captação antes de fechar…'))

    def finish_exit(self):
        try:
            self.save_settings()
        except OSError as error:
            self.exit_choice = None
            messagebox.showerror(tr('Erro ao guardar definições'), str(error), parent=self.root)
            return
        if self.exit_choice == "save":
            temporary = None
            try:
                self.session_file.parent.mkdir(parents=True, exist_ok=True)
                with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", delete=False,
                                                 dir=self.session_file.parent) as output:
                    temporary = Path(output.name)
                    output.write(self.session_json())
                temporary.replace(self.session_file)
            except OSError as error:
                if temporary is not None:
                    temporary.unlink(missing_ok=True)
                self.exit_choice = None
                messagebox.showerror(tr('Não foi possível guardar a sessão'), str(error), parent=self.root)
                return
        self.root.destroy()

    def clear(self):
        self.generation += 1
        self.remote.clear()
        self.history.clear()
        self.pending.clear()
        self.alert_until = 0
        self.alert_panel.pack_forget()
        self.chat.configure(state="normal")
        self.chat.delete("1.0", "end")
        self.chat.configure(state="disabled")

    def export(self):
        target = filedialog.asksaveasfilename(defaultextension=".txt",
            initialfile=f"SHOUT_{dt.date.today()}.txt", filetypes=[(tr('Texto'), "*.txt"), ("CSV", "*.csv")])
        if target:
            try:
                if Path(target).suffix.lower() == ".csv":
                    with Path(target).open("w", encoding="utf-8-sig", newline="") as output:
                        writer = csv.writer(output, delimiter=";")
                        writer.writerow((tr('Hora'), tr('Canal'), tr('Mensagem')))
                        writer.writerows(tuple("'" + value if value.lstrip().startswith(("=", "+", "-", "@"))
                                               else value for value in row) for row in self.history)
                else:
                    Path(target).write_text("\n".join("  ".join(row) for row in self.history) + "\n",
                                            encoding="utf-8")
            except OSError as error:
                messagebox.showerror(tr('Erro ao exportar'), str(error))


if __name__ == "__main__":
    if "--check-update-tls" in sys.argv:
        from updater import check_update_tls
        check_update_tls()
        sys.exit(0)
    if "--check-runtime" in sys.argv:
        sd.query_devices()
        sys.exit(0)
    if sys.platform == "win32":
        import multiprocessing
        multiprocessing.freeze_support()
        if "--smoke-test" in sys.argv:
            from win_smoke import run
            run(Shout, matches, Model)
            sys.exit(0)
    root = tk.Tk()
    if sys.platform == "win32":
        root.state("zoomed")
    app = Shout(root)
    try:
        root.mainloop()
    finally:
        app.remote.stop()
        if app.rrcs_connected and not app.rrcs_busy:
            try:
                app.rrcs.stop()
            except Exception:
                pass
    if app.prepared_update and app.install_on_exit:
        try:
            install_update(app.prepared_update)
        except OSError as error:
            if sys.platform == "win32":
                messagebox.showerror("Atualização SHOUT", str(error))
            print(f"Não foi possível instalar a atualização: {error}", file=sys.stderr)

