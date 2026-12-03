-- Tabellen der Studierenden fuer eine manuelle Schema-Neuanlage loeschen.
-- Zum Neuladen von Testdaten reset-data.sql verwenden. Fremdschluessel beachten:
-- zuerst die abhaengigen Tabellen, dann student.

SET search_path TO student;

DROP TABLE IF EXISTS pruefungsleistung;
DROP TABLE IF EXISTS adresse;
DROP TABLE IF EXISTS student;
