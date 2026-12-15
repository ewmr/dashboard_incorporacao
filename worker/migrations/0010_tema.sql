-- tema de cada usuário: cor de destaque e modo (claro/escuro/automático), em JSON {"acento":"#7F56D9","modo":"auto"}
ALTER TABLE usuarios ADD COLUMN tema TEXT;
