import os
from pathlib import Path
import tempfile
import traceback
import tkinter as tk
import sounddevice as sd
import numpy as np
import sys

def run(Shout, matches, Model):
    with tempfile.TemporaryDirectory() as work:
        os.environ["LOCALAPPDATA"] = work
        with open(sys.argv[2], 'w', encoding='utf8') as log:
            try:
                print(sd.query_hostapis(), file=log, flush=True)
                root = tk.Tk()
                app = Shout(root)
                root.update_idletasks()
                assert len(app.channels) == 24
                assert matches('Rosas, confirma o line check.', 'rosas')
                app.channels[0][1].set('Técnico de Monitores')
                app.append_chat(100, 'FOH', '#ffcc66', 'Confirma o XLR.')
                app.begin_exit("save")
                root = tk.Tk()
                app = Shout(root)
                root.update_idletasks()
                assert app.channels[0][1].get() == 'Técnico de Monitores'
                assert app.history[-1][-1] == 'Confirma o XLR.'
                app.begin_exit("discard")
                print("GUI, 24 channels, keyword, save/restore OK", file=log, flush=True)
                if len(sys.argv)>3:
                    model=Model(sys.argv[3], n_threads=2, print_progress=False)
                    model.transcribe(np.zeros(32000,dtype=np.float32),language="pt")
                    print("Whisper runtime OK",file=log,flush=True)
                print("PASS",file=log)
            except Exception:
                traceback.print_exc(file=log)
                raise SystemExit(1)
