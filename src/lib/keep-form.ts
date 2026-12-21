"use client";
import { startTransition, type FormEvent } from "react";

/**
 * Envia um formulário para uma ação do servidor SEM apagar o que foi digitado.
 *
 * Com `<form action={...}>` o React 19 limpa todos os campos depois de cada envio, inclusive quando
 * o servidor devolve um erro ("CPF inválido", "horário ocupado"...): a pessoa perdia tudo o que tinha
 * escrito (um cadastro inteiro, uma evolução de prontuário). Com `<form onSubmit={keepValues(action)}>`
 * os campos ficam como estavam; a validação do navegador (required, type=email...) continua valendo.
 */
export function keepValues(dispatch: (form: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    const data = new FormData(e.currentTarget, submitter && submitter.getAttribute("name") ? submitter : undefined);
    startTransition(() => dispatch(data));
  };
}
