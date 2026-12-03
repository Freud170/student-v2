-- Einmalige Migration fuer bestehende Tabellen ohne student_username_key.
-- Vorher auf doppelte Usernames pruefen; keine Daten automatisch bereinigen.
-- Mit psql --set=ON_ERROR_STOP=1 --single-transaction ausfuehren.
-- ALTER TABLE prueft auch zwischenzeitlich entstandene Duplikate und bricht dann ab.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '10s';

ALTER TABLE student.student
    ADD CONSTRAINT student_username_key UNIQUE (username);
