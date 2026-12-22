-- McOS Live: ALL wallpapers live. Every static design (winter 01-10 and the
-- seasonal scenic/ribbon pairs) was animated into an MP4 of the same design
-- (1920x1080 h264, Google Drive folder "McOS Wallpapers", anyone-with-link).
-- Convert each static catalog row in place to type='video' pointing at its
-- MP4: names, thumbnails and season tags unchanged, existing "(Live)" rows
-- untouched, so the whole catalog is live video. Idempotent: re-running
-- matches no rows once converted (url already the MP4).
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1UpPqXKLPyKmitD3a2Nb5ZpDsG7-pLpZ1&export=download&confirm=t', season = 'christmas'
WHERE name = 'Santa Hat Ribbon' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1UpPqXKLPyKmitD3a2Nb5ZpDsG7-pLpZ1&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1KzccgNgCikNJ7oxmYM9B9r_H0jmjxKmB&export=download&confirm=t', season = 'winter'
WHERE name = 'Snow Globe' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1KzccgNgCikNJ7oxmYM9B9r_H0jmjxKmB&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1YojzwzgPdj4dqE5nZwst6XjCeGqQhuzj&export=download&confirm=t', season = 'christmas'
WHERE name = 'Christmas Tree' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1YojzwzgPdj4dqE5nZwst6XjCeGqQhuzj&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1amG1dhF8WY-PD0i5PNV5kTfk2U1IT6dk&export=download&confirm=t', season = 'winter'
WHERE name = 'Cozy Cabin Aurora' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1amG1dhF8WY-PD0i5PNV5kTfk2U1IT6dk&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1NvrEz9POUC2rxDgVsdXMP-tDSVzOmYrS&export=download&confirm=t', season = 'newyear'
WHERE name = 'New Year Fireworks' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1NvrEz9POUC2rxDgVsdXMP-tDSVzOmYrS&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=19LSs_Sh7JzqChANr8Z86ScFDFAfvwdGT&export=download&confirm=t', season = 'winter'
WHERE name = 'Aurora Ribbon' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=19LSs_Sh7JzqChANr8Z86ScFDFAfvwdGT&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1dKl7u3KUlQRMosL7SjbXBasBOeQepufG&export=download&confirm=t', season = 'winter'
WHERE name = 'Ice Crystal' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1dKl7u3KUlQRMosL7SjbXBasBOeQepufG&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1-nlh05BXBdV_Nrl4MtVy06ZHSsZMf7rz&export=download&confirm=t', season = 'christmas'
WHERE name = 'Candy Cane Gradient' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1-nlh05BXBdV_Nrl4MtVy06ZHSsZMf7rz&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1rEo5uUrO5yHkqTpNF464J_AS9QJEeYBX&export=download&confirm=t', season = 'winter'
WHERE name = 'Minimal Snow' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1rEo5uUrO5yHkqTpNF464J_AS9QJEeYBX&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=12uhs57XMa8yhumc48gAGgDVRedE4I4lu&export=download&confirm=t', season = 'winter'
WHERE name = 'Ribbon Snow' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=12uhs57XMa8yhumc48gAGgDVRedE4I4lu&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1y1O_cimKp7lS-9sCRW703meVj6ju6Naa&export=download&confirm=t', season = 'spring'
WHERE name = 'Spring Blossom' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1y1O_cimKp7lS-9sCRW703meVj6ju6Naa&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1WgOpuIPzkeiB54h_xHrtAks1RFlhT-15&export=download&confirm=t', season = 'spring'
WHERE name = 'Spring Ribbon' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1WgOpuIPzkeiB54h_xHrtAks1RFlhT-15&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1ZcQt1Zkp2yPGJaxliLdgv-8B3DvsjrmG&export=download&confirm=t', season = 'summer'
WHERE name = 'Summer Beach' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1ZcQt1Zkp2yPGJaxliLdgv-8B3DvsjrmG&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1TFr7_q3k9rCdLnMmWTLJ7RiZiqssz7v6&export=download&confirm=t', season = 'summer'
WHERE name = 'Summer Ribbon' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1TFr7_q3k9rCdLnMmWTLJ7RiZiqssz7v6&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1NHquWiTofxQBZENiVDGz__t00QmkTzGt&export=download&confirm=t', season = 'fall'
WHERE name = 'Fall Colors' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1NHquWiTofxQBZENiVDGz__t00QmkTzGt&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=18HtV6IaqXeDdP1WNJrArrDv5X46-nv4N&export=download&confirm=t', season = 'fall'
WHERE name = 'Fall Ribbon' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=18HtV6IaqXeDdP1WNJrArrDv5X46-nv4N&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1jbOlICD7eF9Zb-LuvIRZv-iamNoeUPBn&export=download&confirm=t', season = 'halloween'
WHERE name = 'Halloween Night' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1jbOlICD7eF9Zb-LuvIRZv-iamNoeUPBn&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1waMo0Ugj1RM2PIBrrD06YjdBw_qzwzaJ&export=download&confirm=t', season = 'halloween'
WHERE name = 'Spooky Ribbon' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1waMo0Ugj1RM2PIBrrD06YjdBw_qzwzaJ&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1dsjyacmZiN6Ct1XZcwNvuqyzgSVxkL2w&export=download&confirm=t', season = 'valentine'
WHERE name = 'Valentine Hearts' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1dsjyacmZiN6Ct1XZcwNvuqyzgSVxkL2w&export=download&confirm=t';
UPDATE public.wallpapers SET type = 'video', url = 'https://drive.usercontent.google.com/download?id=1v_NxKfQ0CtvAbqT2GLdLaK3LK3hZtV5J&export=download&confirm=t', season = 'valentine'
WHERE name = 'Love Ribbon' AND url IS DISTINCT FROM 'https://drive.usercontent.google.com/download?id=1v_NxKfQ0CtvAbqT2GLdLaK3LK3hZtV5J&export=download&confirm=t';
