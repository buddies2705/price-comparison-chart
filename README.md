# Price Comparison Chart

A React application that displays real-time cryptocurrency price data using the Bitquery GraphQL API. The app shows price comparisons for different trading pairs with interactive charts and live data streaming.

## Features

- **Real-time Price Data**: Live streaming of cryptocurrency prices via WebSocket
- **Interactive Charts**: Zoom, pan, and time range selection with Chart.js
- **Multiple Currency Pairs**: Support for various base and quote currencies
- **Live Updates**: Real-time data streaming with keep-alive monitoring
- **Responsive Design**: Mobile-friendly interface
- **Local Storage**: Cached currency list and API token persistence

## Prerequisites

- Node.js (v14 or higher)
- npm or yarn
- Bitquery API token (get one from [bitquery.io](https://bitquery.io/))

## Installation

1. Clone the repository:
```bash
git clone https://github.com/buddies2705/price-comparison-chart.git
cd price-comparison-chart
```

2. Install dependencies:
```bash
npm install
```

3. Start the development server:
```bash
npm start
```

4. Open [http://localhost:3000](http://localhost:3000) in your browser

## Setup

1. **Get a Bitquery API Token**:
   - Visit [bitquery.io](https://bitquery.io/)
   - Sign up and get your API token
   - The token will be stored in your browser's localStorage

2. **Enter Your Token**:
   - When you first open the app, you'll see a token input screen
   - Enter your Bitquery API token
   - Click "Use Token" to validate and save it

3. **Select Currency Pair**:
   - Choose a base currency (e.g., Bitcoin, Ethereum)
   - Choose a quote currency (e.g., USDT, USDC, ETH)
   - Click "Apply" to fetch data

## Usage

### Chart Controls
- **Zoom**: Use mouse wheel or pinch gestures
- **Pan**: Hold Ctrl/Cmd and drag
- **Time Ranges**: Use the time range buttons (1m, 5m, 15m, 1h, 4h, 24h, All)
- **Reset Zoom**: Click "Reset Zoom" to show all data

### Live Data
- **Go Live**: Click to start real-time data streaming
- **Follow**: Toggle to auto-focus on latest data
- **Status**: Shows connection status (Connecting, Live, Error, etc.)

### Currency Selection
- **Base Currency**: Type or select from the dropdown
- **Quote Currency**: Use chips for popular stablecoins or type custom
- **Refresh**: Click the 🔄 button to refresh the currency list

## API Endpoints

The application uses the following Bitquery endpoints:
- **REST API**: `https://streaming.bitquery.io/eap`
- **WebSocket**: `wss://streaming.bitquery.io/eap`

## Security

- API tokens are stored in browser localStorage only
- No tokens are hardcoded in the source code
- All sensitive data is masked in console logs
- The `.gitignore` file excludes common secret files

## Technologies Used

- **React**: Frontend framework
- **Chart.js**: Charting library with zoom/pan support
- **GraphQL**: API queries and subscriptions
- **WebSocket**: Real-time data streaming
- **Axios**: HTTP client for API requests
- **localStorage**: Client-side data persistence

## Project Structure

```
src/
├── App.js          # Main application component
├── App.css         # Styles
├── index.js        # Application entry point
└── index.css       # Global styles
```

## Available Scripts

- `npm start`: Start development server
- `npm test`: Run tests
- `npm run build`: Build for production
- `npm run eject`: Eject from Create React App

## Contributing

1. Fork the repository: [https://github.com/buddies2705/price-comparison-chart](https://github.com/buddies2705/price-comparison-chart)
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## Live Demo

🌐 **Live Application**: [https://price-comparison-chart-pqxnkzjdo.vercel.app](https://price-comparison-chart-pqxnkzjdo.vercel.app)

📖 **GitHub Repository**: [https://github.com/buddies2705/price-comparison-chart](https://github.com/buddies2705/price-comparison-chart)

## License

This project is licensed under the MIT License.

## Support

For issues related to:
- **Bitquery API**: Contact [Bitquery Support](https://bitquery.io/)
- **Application Issues**: Open an issue in this repository
