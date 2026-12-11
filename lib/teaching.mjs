const pair = (question, positive, negative, solo) => ({ question, positive, negative, ...(solo ? { solo } : {}) });

// Each entry carries complete Spanish replies and their English meanings.
export const responsePairs = {
  restaurant: {
    arrival: pair(['¿Tienen reserva?', 'Do you have a reservation?'], ['Sí, tenemos una reserva.', 'Yes, we have a reservation.'], ['No, no tenemos reserva.', 'No, we don’t have a reservation.'], {
      question: ['¿Tiene reserva?', 'Do you have a reservation?'], positive: ['Sí, tengo una reserva.', 'Yes, I have a reservation.'], negative: ['No, no tengo reserva.', 'No, I don’t have a reservation.'],
    }),
    seating: pair(['¿Esta mesa está bien?', 'Is this table okay?'], ['Sí, está bien, gracias.', 'Yes, it’s fine, thank you.'], ['No, otra mesa, por favor.', 'No, another table, please.']),
    drinks: pair(['¿Quiere hielo?', 'Would you like ice?'], ['Sí, con hielo, por favor.', 'Yes, with ice, please.'], ['No, sin hielo, por favor.', 'No, without ice, please.']),
    menu: pair(['¿Quiere una recomendación?', 'Would you like a recommendation?'], ['Sí, por favor.', 'Yes, please.'], ['No, gracias.', 'No, thank you.']),
    food: pair(['¿Quiere algo más?', 'Would you like anything else?'], ['Sí, una ensalada, por favor.', 'Yes, a salad, please.'], ['No, eso es todo, gracias.', 'No, that’s everything, thank you.']),
    'during-meal': pair(['¿Necesita algo más?', 'Do you need anything else?'], ['Sí, más pan, por favor.', 'Yes, more bread, please.'], ['No, gracias. Todo está bien.', 'No, thank you. Everything is fine.']),
    bill: pair(['¿Desean algo más?', 'Would you like anything else?'], ['Sí, un café, por favor.', 'Yes, a coffee, please.'], ['No, la cuenta, por favor.', 'No, the bill, please.']),
    payment: pair(['¿Quiere el recibo?', 'Would you like the receipt?'], ['Sí, el recibo, por favor.', 'Yes, the receipt, please.'], ['No, gracias.', 'No, thank you.']),
  },
  'catching-up': {
    greetings: pair(['¿Todo bien?', 'Is everything going well?'], ['Sí, todo bien, gracias. ¿Y vos?', 'Yes, everything is good, thank you. And you?'], ['Más o menos. Estoy un poco cansado.', 'So-so. I’m a little tired.']),
    family: pair(['¿Tu familia está bien?', 'Is your family doing well?'], ['Sí, mi familia está bien, gracias.', 'Yes, my family is doing well, thank you.'], ['No, fue una semana difícil.', 'No, it was a difficult week.']),
    work: pair(['¿Va bien el proyecto?', 'Is the project going well?'], ['Sí, va bien.', 'Yes, it’s going well.'], ['No, tenemos algunos problemas.', 'No, we have a few problems.']),
    'your-news': pair(['¿Estuvo bien el viaje?', 'Did the trip go well?'], ['Sí, estuvo bien, gracias.', 'Yes, it went well, thank you.'], ['No, fue un poco difícil.', 'No, it was a little difficult.']),
    'weekend-goodbye': pair(['¿Tenés planes para el fin de semana?', 'Do you have plans for the weekend?'], ['Sí, voy a descansar.', 'Yes, I’m going to rest.'], ['No, todavía no tengo planes.', 'No, I don’t have plans yet.']),
  },
  hotel: { general: pair(['¿Tiene una reserva?', 'Do you have a reservation?'], ['Sí, tengo una reserva.', 'Yes, I have a reservation.'], ['No, no tengo reserva.', 'No, I don’t have a reservation.']) },
  directions: { general: pair(['¿Va a pie?', 'Are you going on foot?'], ['Sí, voy a pie.', 'Yes, I’m going on foot.'], ['No, voy en taxi.', 'No, I’m going by taxi.']) },
};

export const learnRules = `LEARN MODE: Be an instructor first, role-play partner second. Assume no prior Spanish, even when a previous review lists practice. Explain in ENGLISH what every newly introduced Spanish question or expression means and when to use it. Do not make the learner infer meaning from Spanish alone.
For a new yes/no question, explicitly teach BOTH context-appropriate replies, not just sí/no and not only the negative case. Explain the question in English, demonstrate ONE complete positive Spanish response with its English meaning, ask the learner to repeat it, and END YOUR TURN. After their actual attempt, teach the negative response with its English meaning, ask for repetition, and END YOUR TURN. Then practice choosing each reply in context. Use the supplied responsePairs as examples. Explain any unfamiliar words such as reservation, with/without ice, numbers or family terms before testing them. Do not dump both replies or several exercises into one spoken turn.
For open questions or either/or questions, teach meaningful alternatives rather than forcing an unnatural yes/no response. Let learners choose truthful answers; negative family/work examples are fictional practice, not assumed personal facts.
Each spoken turn has exactly ONE learner action. The instant you say repeat, your turn, try it, or ask a practice question, stop speaking. Do not add the next question, praise, answer for the learner, or move to the other reply in the same turn. Silence is thinking time, never permission to continue. Never claim the learner spoke, understood or succeeded without a real attempt.
After explaining meaning and practicing both replies, replay the familiar question in Spanish without instantly translating it. If the learner asks for help, explain again in English and repeat the SAME exercise. Keep English coaching available throughout Learn mode. Do not prioritize finishing the scenario over teaching it.`;
