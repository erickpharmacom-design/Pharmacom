-- Novos tipos de parceiro além de atleta e influenciador: anúncios (ADS), site e afiliado.
-- As funções de cadastro validam o tipo convertendo o texto para este enum, então basta incluir os valores.
alter type contacts.athlete_profile_type add value if not exists 'ads';
alter type contacts.athlete_profile_type add value if not exists 'site';
alter type contacts.athlete_profile_type add value if not exists 'affiliate';
