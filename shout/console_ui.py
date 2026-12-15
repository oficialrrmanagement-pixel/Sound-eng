"""SHOUT • desktop console for the existing audio, routing and chat controllers."""
import languages as lang
from languages import tr
import tkinter as tk
from tkinter import ttk

BG, PANEL, CARD = '#161714', '#20211e', '#272824'
RULE, GOLD, WHITE, MUTED, GREEN = '#45453e', '#f4d296', '#f4f1e8', '#bdbbb2', '#8ee6a5'


def face(size, bold=False):
    return ('Helvetica', -size, 'bold' if bold else 'normal')


def frame(parent, bg=PANEL, **kw):
    return tk.Frame(parent, bg=bg, **kw)


def label(parent, text='', size=13, fg=WHITE, bold=False, bg=None, **kw):
    return tk.Label(parent, text=text, fg=fg, bg=bg or parent['bg'], font=face(size, bold),
                    bd=0, padx=0, pady=0, **kw)


def action(parent, title, command, style='TButton', **kw):
    return ttk.Button(parent, text=title, command=command, style=style, **kw)


def tile(parent, title):
    card = frame(parent, '#1b1c19', highlightthickness=1, highlightbackground=RULE)
    card.pack(side='left', fill='y', padx=(0, 9))
    label(card, title, 10, MUTED, True).pack(anchor='w', padx=11, pady=(5, 0))
    return card


class Meter(tk.Canvas):
    def __init__(self, parent):
        super().__init__(parent, height=12, width=60, bg='#10110f', highlightthickness=0)
        self.last = None
        self.bars = [self.create_rectangle(0, 0, 0, 0, width=0, fill='#30312c') for _ in range(24)]
        self.bind('<Configure>', self.layout)

    def layout(self, event):
        unit = (event.width-3)/24
        for i, bar in enumerate(self.bars):
            self.coords(bar, 2+int(i*unit), 2, int((i+1)*unit), 10)

    def display(self, value, clip):
        count = round(value*24/60)
        if self.last == (count, clip):
            return
        self.last = count, clip
        for i, bar in enumerate(self.bars):
            col = '#f78b79' if clip else GOLD if i >= 21 else GREEN
            self.itemconfigure(bar, fill=col if i < count else '#30312c')


class Console:
    def console(self, root, logo, version, models):
        style = ttk.Style(root)
        style.configure('TButton', font=face(13), padding=(10, 7), background='#1a1b18',
                        bordercolor=RULE, lightcolor='#1a1b18', darkcolor='#1a1b18', focuscolor=RULE)
        style.configure('Accent.TButton', background='#493c29', foreground=GOLD, bordercolor='#d2af71',
                        lightcolor='#493c29', darkcolor='#493c29', font=face(13, True))
        style.configure('Stop.TButton', background='#402b28', foreground='#ffb7a9',
                        bordercolor='#85554b', lightcolor='#402b28', darkcolor='#402b28')
        style.configure('Small.TButton', padding=(6, 4), font=face(12))
        style.configure('TCombobox', padding=(4, 3), arrowsize=13, arrowcolor=GOLD)
        style.configure('TEntry', padding=5, bordercolor=RULE, lightcolor=BG, darkcolor=BG)
        style.configure('Vertical.TScrollbar', arrowsize=10, background='#53544a', borderwidth=0,
                        troughcolor=BG, lightcolor=RULE, darkcolor=RULE)
        style.configure('TCheckbutton', font=face(12), background=PANEL)
        self.status = tk.StringVar()
        self.checking = self.manual_check = self.install_on_exit = False
        root.configure(bg=BG)
        root.minsize(1000, 630)
        root.geometry(f'{min(1340,max(1040,root.winfo_screenwidth()-60))}x{min(850,max(640,root.winfo_screenheight()-105))}')
        self.brand_logo = tk.PhotoImage(data=logo).subsample(3, 3)
        root.iconphoto(True, self.brand_logo)
        top = frame(root)
        top.pack(fill='x', ipady=1)
        label(top, image=self.brand_logo).pack(side='left', padx=(18,10), pady=11)
        brand = frame(top)
        brand.pack(side='left')
        label(brand, 'TEAM DUCK', 11, GOLD, True).pack(anchor='w')
        label(brand, 'SHOUT', 30, WHITE, True).pack(anchor='w')
        label(top, 'v'+version, 13, GOLD, True).pack(side='left', padx=(9,14))
        self.start_button = action(top, tr('Iniciar'), self.toggle, 'Accent.TButton', width=9)
        self.start_button.pack(side='right', padx=(8,17))
        self.live = label(top, tr('●  Captação parada'), 13, MUTED, True)
        self.live.pack(side='right', padx=8)
        nav = frame(top)
        nav.pack(side='right', padx=10)
        for t, cmd in [(tr('Vista geral'), self.overview), (tr('Matriz'), self.open_matrix),
                       (tr('GPI / Sinais'), self.open_gpi), ('Remote · Tablet', lambda: self.remote.show(root))]:
            action(nav, t, cmd, 'Accent.TButton' if t==tr('Vista geral') else 'TButton',width=-1).pack(side='left',padx=3)
        caption=label(top,'',14,WHITE,anchor='w',width=1)
        caption.pack(side='left',fill='x',expand=True)
        caption.bind('<Configure>',lambda e:caption.configure(text=tr('—    Intercom · Transcrição em direto') if e.width>=242 else 'Intercom' if e.width>=76 else ''))
        frame(root, RULE, height=1).pack(fill='x')
        strip=frame(root,BG)
        strip.pack(fill='x',padx=15,pady=10)
        self.count=label(tile(strip,tr('ENTRADAS ATIVAS')),'00',18,WHITE,True)
        self.count.pack(anchor='w',padx=11,pady=(0,4))
        self.model_keys=list(models)
        self.model_selector=ttk.Combobox(tile(strip,tr('MOTOR DE VOZ')),state='readonly',width=20,
                                         font=face(13,True),values=list(models))
        self.model_selector.current(1)
        self.model_selector.pack(padx=6,pady=(1,4))
        self.net=label(tile(strip,tr('REDE')),'OSC  ·  RRCS',12,MUTED,True)
        self.net.pack(anchor='w',padx=9,pady=(3,5))
        self.strip=strip
        for b in (action(strip,tr('Guardar preset'),self.save_preset),action(strip,tr('Carregar preset'),self.load_preset),
                  action(strip,tr('Guardar patch'),self.save_patch),action(strip,tr('Abrir patch'),self.load_patch)):
            b.configure(style='Small.TButton', width=-1)
            b.pack(side='right',padx=(5,0),ipady=3)
        footer=frame(root,BG)
        footer.pack(side='bottom',fill='x',padx=15,pady=7)
        self.update_button=action(footer,tr('↻ Atualizar'),lambda:self.check_update(True),'Small.TButton')
        self.update_button.pack(side='left')
        self.refresh_button=action(footer,tr('Atualizar entradas'),self.refresh,'Small.TButton')
        self.refresh_button.pack(side='left',padx=(6,0))
        label(footer,'Developed by Rosas',11,MUTED,True).pack(side='right',padx=(8,0))
        self.interface=ttk.Combobox(footer,values=lang.NAMES,width=10,state='readonly',font=face(12))
        self.speech=ttk.Combobox(footer,values=lang.NAMES,width=10,state='readonly',font=face(12))
        for ctrl,title in ((self.speech,tr('Fala')),(self.interface,tr('Idioma'))):
            ctrl.current(0)
            ctrl.pack(side='right',padx=(4,6))
            label(footer,title,12,GOLD,True).pack(side='right')
        self.interface.bind('<<ComboboxSelected>>',lambda _:lang.switch(self,lang.LANGS[self.interface.current()]))
        label(footer,textvariable=self.status,fg=MUTED,size=12,anchor='w',width=1).pack(side='left',fill='x',expand=True,padx=10)
        main=frame(root,BG)
        main.pack(fill='both',expand=True,padx=12)
        main.rowconfigure(0,weight=1)
        self.main_area=main
        for i,(minimum,weight) in enumerate(((272,2),(385,6),(275,2))):
            main.columnconfigure(i, minsize=minimum, weight=weight)
        panes=[]
        for i in range(3):
            pane=frame(main,highlightthickness=1,highlightbackground='#393b34',padx=10,pady=10)
            pane.grid(row=0,column=i,sticky='nsew',padx=3)
            pane.grid_propagate(False)
            pane.pack_propagate(False)
            panes.append(pane)
        left,center,right=panes
        label(left,tr('Canais de entrada'),20,WHITE,True).pack(anchor='w',pady=(0,5))
        label(left,tr('Clica no número para mudar a cor.'),12,MUTED).pack(anchor='w',pady=(0,10))
        canvas=tk.Canvas(left,width=1,highlightthickness=0,background=PANEL)
        scroll=ttk.Scrollbar(left,command=canvas.yview)
        scroll.pack(side='right',fill='y')
        canvas.pack(side='left',fill='both',expand=True)
        canvas.configure(yscrollcommand=scroll.set,yscrollincrement=12)
        self.inputs=frame(canvas)
        window=canvas.create_window(0,0,window=self.inputs,anchor='nw')
        canvas.bind('<Configure>',lambda e: canvas.itemconfigure(window,width=e.width))
        self.inputs.bind('<Configure>',lambda _:canvas.configure(scrollregion=canvas.bbox('all')))
        def wheel(e):
            if str(e.widget).startswith(str(canvas)):
                canvas.yview_scroll(-max(-5,min(5,e.delta)), 'units')
        root.bind('<MouseWheel>',wheel,add='+')
        self.channel_canvas=canvas
        h=frame(center)
        h.pack(fill='x',pady=(0,9))
        label(h,tr('Chat em direto'),20,WHITE,True).pack(side='left')
        action(h,tr('Exportar chat'),self.export,'Small.TButton').pack(side='right')
        action(h,tr('Limpar chat'),self.clear,'Small.TButton').pack(side='right',padx=5)
        self.alert_panel=frame(center,'#342d21',highlightthickness=2,highlightbackground=GOLD)
        self.alert_from=label(self.alert_panel,'',13,GOLD,True,anchor='w',width=1)
        self.alert_from.pack(fill='x',padx=(13,120),pady=(11,0))
        self.alert=label(self.alert_panel,'',24,WHITE,True,wraplength=390,justify='left',anchor='w')
        self.alert.configure(padx=13,pady=12)
        self.alert.pack(side='left',fill='both',expand=True)
        self.mascot=label(self.alert_panel)
        self.load_mascots()
        self.mascot.lift()
        center.bind('<Configure>',lambda e:self.resize_alert(e.width))
        self.terms_panel(right)
        return center

    def overview(self):
        self.channel_canvas.yview_moveto(0)
        self.chat.see('end')
        self.root.lift()

    def indicators(self):
        on=self.stop_event is not None
        network=' · '.join(n for n,v in [('OSC',self.gpi.socket is not None),('RRCS',self.rrcs_connected),
                                         ('Remote',self.remote.server is not None)] if v)
        state=(on,network,len(self.active_routes))
        if getattr(self,'last_indicators',None)==state:
            return
        self.last_indicators=state
        self.live.configure(text=tr('●  Captação ativa') if on else tr('●  Captação parada'),fg=GREEN if on else MUTED)
        self.start_button.configure(style='Stop.TButton' if on else 'Accent.TButton')
        self.count.configure(text=f'{state[2]:02d} / 24')
        self.net.configure(text=network or 'OSC · RRCS  /  Off',fg=GREEN if network else MUTED)

    def channel_row(self,idx,enabled,name,color,default):
        card=frame(self.inputs,CARD,highlightthickness=1,highlightbackground=RULE,padx=9,pady=8)
        card.pack(fill='x',padx=(0,5),pady=(0,10))
        self.channel_cards.append(card)
        card.columnconfigure(1,weight=1)
        swatch=label(card,f'{idx+1:02d}',21,color.get(),True,cursor='hand2',takefocus=True)
        swatch.grid(row=0,column=0,padx=(0,8))
        for key in ('<Button-1>','<Return>','<space>'):
            swatch.bind(key,lambda e:self.pick_color(color,swatch))
        entry=tk.Entry(card,textvariable=name,font=face(16,True),fg=WHITE,bg=CARD,insertbackground=GOLD,
                       highlightthickness=0,bd=0,width=4,selectbackground='#564935')
        entry.grid(row=0,column=1,sticky='ew')
        level=label(card,'—',11,MUTED,anchor='e')
        level.grid(row=0,column=2,sticky='e')
        selector=ttk.Combobox(card,state='readonly',width=4,font=face(12),values=list(self.input_options))
        selector.grid(row=1,column=0,columnspan=2,sticky='ew',pady=(5,8),padx=(0,4))
        selector.bind('<<ComboboxSelected>>',lambda _:self.assign_channel(idx))
        if idx==0:
            selector.set(default)
        control=action(card,tr('Adicionar'),lambda:self.toggle_channel(idx),'Small.TButton',width=9)
        control.grid(row=1,column=2,sticky='e',pady=(5,8))
        meter=Meter(card)
        meter.grid(row=2,column=0,columnspan=3,sticky='ew')
        self.channels.append((enabled,name,color))
        self.channel_buttons.append(control)
        self.channel_color_buttons.append(swatch)
        self.channel_selectors.append(selector)
        self.meters.append((meter,level))

    def terms_panel(self,right):
        label(right,tr('Alertas'),20,WHITE,True).pack(anchor='w')
        frame(right,RULE,height=1).pack(fill='x',pady=8)

        def field(title,hint,height):
            heading=frame(right)
            heading.pack(fill='x',pady=(0,5))
            label(heading,title,15,WHITE,True).pack(side='left')
            holder=frame(right)
            holder.pack(fill='both',expand=True)
            edit=tk.Text(holder,width=2,height=height,padx=9,pady=5,font=face(14),spacing1=5,spacing3=5,
                         undo=True,wrap='word',**self.editor_colors)
            bar=ttk.Scrollbar(holder,command=edit.yview)
            bar.pack(side='right',fill='y')
            edit.configure(yscrollcommand=bar.set)
            edit.pack(fill='both',expand=True)
            def remove():
                if edit.tag_ranges('sel'):
                    edit.delete('sel.first','sel.last')
                elif edit.compare('insert lineend','==','end-1c'):
                    edit.delete('insert linestart -1c','end-1c')
                else:
                    edit.delete('insert linestart','insert lineend +1c')
                edit.focus_set()
            action(heading,tr('Retirar'),remove,'Small.TButton').pack(side='right')

            row=frame(right)
            row.pack(fill='x',pady=(5,0))
            value=ttk.Entry(row,width=6,font=face(13))
            def add(event=None):
                word=value.get().strip()
                if word:
                    existing=edit.get('1.0','end-1c')
                    edit.insert('end-1c', ('\n' if existing and not existing.endswith('\n') else '')+word)
                    edit.mark_set('insert','end-1c')
                    edit.see('end')
                    value.delete(0,'end')
                    value.focus_set()
            value.bind('<Return>',add)
            action(row,'+ '+hint,add,'Small.TButton').pack(side='right',padx=(5,0))
            value.pack(fill='x',expand=True)
            return edit

        self.keywords=field(tr('Palavras e expressões'),tr('Alerta'),3)
        label(right,tr('Uma por linha. Usa | para variantes.'),12,MUTED).pack(anchor='w',pady=4)
        controls=frame(right)
        controls.pack(fill='x')
        for text,cmd,style in [(tr('Testar alerta'),self.test_alert,'TButton'),(tr('Confirmar'),self.acknowledge_alert,'Accent.TButton')]:
            action(controls,text,cmd,style).pack(side='left',fill='x',expand=True,padx=2)
        ttk.Checkbutton(right,text=tr('Animar anões nos alertas'),variable=self.animations).pack(anchor='w',pady=5)
        frame(right,RULE,height=1).pack(fill='x',pady=(0,6))
        self.vocab=field(tr('Vocabulário técnico'),tr('Termo'),4)
        self.keywords.bind('<<Modified>>',self.update_alert_terms)
        self.keywords.edit_modified(False)
