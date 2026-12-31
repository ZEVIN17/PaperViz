// Local wall-clock hours. The last greeting continues past midnight.
const greetings = [
  [5, 'morning', ['早上好', '今天想读点什么？'], ['Good morning', 'What shall we read today?']],
  [11, 'noon', ['中午好', '一起读一小段？'], ['Hi there', 'Shall we read a little over lunch?']],
  [14, 'afternoon', ['下午好', '想从哪儿读起？'], ['Good afternoon', 'Where shall we start?']],
  [18, 'evening', ['晚上好', '想聊聊哪一段？'], ['Good evening', 'What caught your eye today?']],
  [22, 'night', ['夜深了', '陪你慢慢读。'], ['It’s late', 'Let’s take it one page at a time.']],
]

export function chatGreeting(now = new Date()) {
  const hour = now.getHours()
  const next = greetings.findIndex(([start]) => start > hour)
  const [, period, zh, en] = next < 1 ? greetings.at(-1) : greetings[next - 1]
  const change = new Date(now)
  change.setHours(next < 0 ? greetings[0][0] + 24 : greetings[next][0], 0, 0, 0)
  return { period, zh, en, delay: change - now }
}
